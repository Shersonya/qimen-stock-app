/** @jest-environment node */

import {
  buildPatternConfigOverride,
  buildRiskConfigOverride,
  createDefaultWorkspaceSettings,
  sanitizeWorkspaceSettings,
  serializeWorkspaceSettings,
} from '@/lib/workspace-settings';

describe('workspace settings helpers', () => {
  it('sanitizes partial input with defaults and valid enums', () => {
    const settings = sanitizeWorkspaceSettings({
      patternMap: {
        青龙返首: {
          enabled: false,
          level: 'B',
          weight: 21,
        },
      },
      risk: {
        minRatingDefault: 'A',
        invalidatingStates: ['空亡', '未知状态'],
      },
      visual: {
        boardAccentColor: '#ffffff',
      },
      dragonHead: {
        circuitBreaker: {
          limitDownCount: 66,
        },
        manual: {
          blacklist: ['被监管个股'],
        },
      },
    });

    expect(settings.patternMap.青龙返首).toMatchObject({
      enabled: false,
      level: 'B',
      weight: 21,
    });
    expect(settings.risk.minRatingDefault).toBe('A');
    expect(settings.risk.invalidatingStates).toEqual(['空亡']);
    expect(settings.visual.boardAccentColor).toBe('#ffffff');
    expect(settings.dragonHead.circuitBreaker.limitDownCount).toBe(66);
    expect(settings.dragonHead.manual.blacklist).toEqual(['被监管个股']);
  });

  it('serializes settings and builds API override payloads', () => {
    const settings = createDefaultWorkspaceSettings();

    settings.patternMap.青龙返首 = {
      enabled: false,
      level: 'C',
      weight: 5,
    };
    settings.risk.excludeTopEvilPatterns = false;
    settings.dragonHead.weights.volumeRatio = 40;

    const raw = serializeWorkspaceSettings(settings);
    const patternOverride = buildPatternConfigOverride(settings);
    const riskOverride = buildRiskConfigOverride(settings);

    expect(raw).toContain('"青龙返首"');
    expect(raw).toContain('"dragonHead"');
    expect(patternOverride.patternOverrides?.青龙返首).toEqual({
      enabled: false,
      level: 'C',
      weight: 5,
    });
    expect(riskOverride).toEqual({
      excludeInvalidCorePalaces: true,
      excludeTopEvilPatterns: false,
    });
  });

  it('normalizes hostile numeric settings into scoring-safe ranges', () => {
    const settings = sanitizeWorkspaceSettings({
      patternMap: {
        青龙返首: {
          weight: -400,
        },
      },
      thresholds: {
        S: -10,
        A: 9_999,
        B: -20,
      },
      dragonHead: {
        weights: {
          volumeRatio: -500,
          speed10m: Number.POSITIVE_INFINITY,
          driveRatio: 1e308,
          sealRatio: 0,
          breakoutFreq: 0,
        },
      },
    });

    expect(settings.patternMap.青龙返首.weight).toBe(0);
    expect(settings.thresholds).toEqual({ S: 50, A: 49, B: 0 });
    expect(
      Object.values(settings.dragonHead.weights).every(
        (weight) => Number.isFinite(weight) && weight >= 0,
      ),
    ).toBe(true);
    expect(
      Object.values(settings.dragonHead.weights).reduce(
        (total, weight) => total + weight,
        0,
      ),
    ).toBeCloseTo(100, 6);
  });
});
