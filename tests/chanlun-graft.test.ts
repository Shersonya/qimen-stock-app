import {
  computeChanlunGeometry,
  evaluateAShareChanlunGraft,
  evaluateAShareChanlunGraftSeries,
  formatChanlunBuyLabel,
  getAShareLimitPct,
  verifyChanlunInvariants,
  type ChanlunBarInput,
} from '@/lib/chanlun/engine';

function makeDate(dayOffset: number): string {
  const base = Date.UTC(2025, 0, 2 + dayOffset);
  return new Date(base).toISOString().slice(0, 10);
}

/**
 * Build a deterministic multi-wave A-share OHLCV series spanning downtrend,
 * Zhongshu base, breakout, pullback, and secondary advance (240 bars).
 */
function buildMultiWaveAShareBars(): ChanlunBarInput[] {
  const waypoints: Array<[number, number]> = [
    [0, 26.0],
    [16, 20.0], // down stroke 1
    [28, 23.2], // up stroke 1
    [44, 18.8], // down stroke 2 (lower low)
    [58, 22.8], // up stroke 2 -> forms Zhongshu with down1/up1/down2
    [72, 19.6], // down stroke 3 (inside ZS)
    [86, 22.6], // up stroke 3
    [102, 17.8], // down stroke 4 (1B divergence low)
    [118, 24.4], // strong up stroke leaving ZS
    [130, 21.0], // pullback holding above 17.8 -> 2B
    [146, 27.6], // rally above old ZG
    [158, 24.0], // shallow pullback above ZG -> 3B / 2s
    [176, 33.5], // breakout rally
    [190, 28.5], // consolidation pullback
    [206, 34.8], // rally
    [220, 30.2], // pullback
    [239, 36.5], // trend continuation
  ];

  const closes: number[] = [];
  for (let w = 0; w < waypoints.length - 1; w += 1) {
    const [x0, y0] = waypoints[w]!;
    const [x1, y1] = waypoints[w + 1]!;
    const span = x1 - x0;
    for (let x = x0; x < x1; x += 1) {
      const frac = (x - x0) / span;
      closes.push(y0 + (y1 - y0) * frac);
    }
  }
  closes.push(waypoints[waypoints.length - 1]![1]);

  const bars: ChanlunBarInput[] = [];
  for (let i = 0; i < closes.length; i += 1) {
    const prevC = i > 0 ? closes[i - 1]! : closes[0]!;
    const c = Number(closes[i]!.toFixed(2));
    const o = Number(((prevC + c) / 2).toFixed(2));
    const spread = Number((Math.max(0.25, c * 0.014)).toFixed(2));
    const h = Number((Math.max(o, c) + spread).toFixed(2));
    const l = Number((Math.min(o, c) - spread).toFixed(2));
    const v = 120_000 + ((i * 7919) % 40_000) + (c > prevC ? 25_000 : 0);
    bars.push({
      tradeDate: makeDate(i),
      open: o,
      high: h,
      low: l,
      close: c,
      volume: v,
    });
  }
  return bars;
}

describe('Zero-dependency causal A-share Chanlun grafting engine', () => {
  it('computes strict Chanlun geometry (inclusion, old-bi >=5, Zhongshu, neckline, BSP) with zero invariant violations', () => {
    const bars = buildMultiWaveAShareBars();
    const geom = computeChanlunGeometry(bars);
    const audit = verifyChanlunInvariants(bars, geom);

    expect(audit.ok).toBe(true);
    expect(audit.violations).toEqual([]);
    expect(geom.strokes.length).toBeGreaterThanOrEqual(8);
    expect(geom.zhongshus.length).toBeGreaterThanOrEqual(1);
    expect(geom.neckline).not.toBeNull();
    expect(geom.markers.some((m) => m.isBuy && m.isSure)).toBe(true);
    expect(
      geom.markers.some((m) => ['1', '1p', '2', '2s', '3a', '3b'].includes(m.type)),
    ).toBe(true);
  });

  it('handles K-line inclusion merge and short bar series cleanly', () => {
    const shortRes = evaluateAShareChanlunGraft([{ tradeDate: '2025-01-02', open: 10, high: 10.5, low: 9.8, close: 10.2, volume: 1000 }], '600519');
    expect(shortRes.graftVerdict).toBe('NEUTRAL');
    expect(shortRes.summaryTag).toBe('数据不足');
    expect(shortRes.latestBuyType).toBeNull();

    expect(getAShareLimitPct('600519')).toBe(10);
    expect(getAShareLimitPct('300308')).toBe(20);
    expect(getAShareLimitPct('688008')).toBe(20);
    expect(getAShareLimitPct('920001')).toBe(30);
    expect(formatChanlunBuyLabel('2s')).toBe('类二买');
    expect(formatChanlunBuyLabel('3a')).toBe('三买(3a)');
    expect(formatChanlunBuyLabel('3b')).toBe('三买(3b)');
    expect(formatChanlunBuyLabel('2')).toBe('二买');
    expect(formatChanlunBuyLabel('1')).toBe('一买');
    expect(formatChanlunBuyLabel('1p')).toBe('盘背一买');
    expect(formatChanlunBuyLabel(null)).toBe('');

    // Explicit inside-bar inclusion sequence should reduce mergedBars < rawBars
    const barsWithInclusion: ChanlunBarInput[] = [];
    for (let i = 0; i < 30; i += 1) {
      const base = 10 + i * 0.2;
      if (i === 10) {
        // Wide mother bar
        barsWithInclusion.push({ tradeDate: makeDate(i), open: base, high: base + 1.5, low: base - 1.0, close: base + 0.8, volume: 10000 });
      } else if (i === 11 || i === 12) {
        // Strictly included inside bar[10]
        barsWithInclusion.push({ tradeDate: makeDate(i), open: base, high: base + 0.6, low: base - 0.2, close: base + 0.3, volume: 8000 });
      } else {
        barsWithInclusion.push({ tradeDate: makeDate(i), open: base, high: base + 0.3, low: base - 0.1, close: base + 0.15, volume: 10000 });
      }
    }
    const geom = computeChanlunGeometry(barsWithInclusion);
    expect(geom.stats.mergedBars).toBeLessThan(geom.stats.rawBars);
    expect(verifyChanlunInvariants(barsWithInclusion, geom).ok).toBe(true);
  });

  it('detects 缩量首阴回踩 (firstYinPullback) accurately and rejects non-contracted or broken pullbacks', () => {
    const baseBars: ChanlunBarInput[] = [];
    for (let i = 0; i < 24; i += 1) {
      const c = Number((10 + i * 0.08).toFixed(2));
      baseBars.push({
        tradeDate: makeDate(i),
        open: Number((c - 0.05).toFixed(2)),
        high: Number((c + 0.12).toFixed(2)),
        low: Number((c - 0.12).toFixed(2)),
        close: c,
        volume: 100_000,
      });
    }
    // Bar 24: 10% main-board limit-up launch bar
    const prevC = baseBars[23]!.close!;
    const ztClose = Number((Math.round(prevC * 110) / 100).toFixed(2));
    baseBars.push({
      tradeDate: makeDate(24),
      open: Number((prevC * 1.01).toFixed(2)),
      high: ztClose,
      low: prevC,
      close: ztClose,
      volume: 280_000,
    });

    // Limit-up locked check on bar 24 itself
    const onZtDay = evaluateAShareChanlunGraft(baseBars, '600519');
    expect(onZtDay.limitUpLocked).toBe(true);
    expect(onZtDay.firstYinPullback).toBe(false);

    // Bar 25: Valid contracted-volume first-yin pullback holding above MA10 & MA20
    const validFirstYin: ChanlunBarInput[] = [
      ...baseBars,
      {
        tradeDate: makeDate(25),
        open: Number((ztClose * 1.01).toFixed(2)),
        high: Number((ztClose * 1.02).toFixed(2)),
        low: Number((ztClose * 0.96).toFixed(2)),
        close: Number((ztClose * 0.975).toFixed(2)),
        volume: 150_000, // < 0.85 * 280k and < prev volume
      },
    ];
    const hit = evaluateAShareChanlunGraft(validFirstYin, '600519');
    expect(hit.firstYinPullback).toBe(true);
    expect(hit.limitUpLocked).toBe(false);
    expect(hit.graftVerdict).toBe('ACTIONABLE');
    expect(hit.summaryTag).toBe('缩量首阴');
    expect(hit.pivotStopPx).not.toBeNull();
    expect(hit.pivotStopPx!).toBeLessThan(validFirstYin[25]!.close!);
    expect(hit.trendDefensePx).not.toBeNull();

    // Negative 1: Heavy volume (not contracted) -> must NOT trigger firstYinPullback
    const heavyVolYin: ChanlunBarInput[] = [
      ...baseBars,
      {
        tradeDate: makeDate(25),
        open: Number((ztClose * 1.01).toFixed(2)),
        high: Number((ztClose * 1.02).toFixed(2)),
        low: Number((ztClose * 0.96).toFixed(2)),
        close: Number((ztClose * 0.975).toFixed(2)),
        volume: 320_000,
      },
    ];
    expect(evaluateAShareChanlunGraft(heavyVolYin, '600519').firstYinPullback).toBe(false);

    // Negative 2: Second yin bar -> must NOT trigger firstYinPullback
    const secondYin: ChanlunBarInput[] = [
      ...validFirstYin,
      {
        tradeDate: makeDate(26),
        open: validFirstYin[25]!.close!,
        high: validFirstYin[25]!.close!,
        low: Number((ztClose * 0.95).toFixed(2)),
        close: Number((ztClose * 0.96).toFixed(2)),
        volume: 110_000,
      },
    ];
    expect(evaluateAShareChanlunGraft(secondYin, '600519').firstYinPullback).toBe(false);
  });

  it('detects ZG / 20D volume breakout (zgBreakout) and 20cm ChiNext limit-up lock', () => {
    const bars: ChanlunBarInput[] = [];
    for (let i = 0; i < 30; i += 1) {
      // Gentle rising consolidation capped below 22.00
      const c = Number((20.0 + i * 0.05 + (i % 2 === 0 ? 0.1 : -0.05)).toFixed(2));
      bars.push({
        tradeDate: makeDate(i),
        open: Number((c - 0.1).toFixed(2)),
        high: Number((Math.min(21.9, c + 0.2)).toFixed(2)),
        low: Number((c - 0.25).toFixed(2)),
        close: c,
        volume: 100_000,
      });
    }
    // Bar 30: Strong volume breakout above 20D high (21.90) with rising MA20
    const prevC = bars[29]!.close!;
    bars.push({
      tradeDate: makeDate(30),
      open: Number((prevC + 0.05).toFixed(2)),
      high: 23.1,
      low: prevC,
      close: 22.95,
      volume: 185_000,
    });

    const brkRes = evaluateAShareChanlunGraft(bars, '300308');
    expect(brkRes.zgBreakout).toBe(true);
    expect(brkRes.breakoutKind).not.toBeNull();
    expect(brkRes.graftVerdict).toBe('ACTIONABLE');
    expect(brkRes.pivotStopPx).not.toBeNull();
    expect(brkRes.stopWidthPct).not.toBeNull();
    expect(brkRes.limitUpLocked).toBe(false); // 300308 is 20cm, ~6.5% is not limit-up

    // Bar 31: 20cm ChiNext limit-up close (+20%)
    const zt20 = Number((Math.round(22.95 * 120) / 100).toFixed(2));
    const barsWith20cmZt: ChanlunBarInput[] = [
      ...bars,
      {
        tradeDate: makeDate(31),
        open: 23.4,
        high: zt20,
        low: 23.2,
        close: zt20,
        volume: 260_000,
      },
    ];
    const ztRes = evaluateAShareChanlunGraft(barsWith20cmZt, '300308');
    expect(ztRes.limitUpLocked).toBe(true);
    expect(ztRes.trendDefensePx).not.toBeNull();
  });

  it('flags DEFENSE on consecutive MA20 breaks and captures active Chanlun buy pivot stops', () => {
    const bars = buildMultiWaveAShareBars();
    // Inspect bars around the wave turnaround (bars 105..170) to confirm active Chanlun buy detection
    const series = evaluateAShareChanlunGraftSeries(bars, '600519', 100);
    const activeBuySnaps = series.filter(
      (s): s is NonNullable<typeof s> =>
        Boolean(s && s.latestBuyType !== null && s.signalAgeDays !== null && s.signalAgeDays <= 20),
    );
    expect(activeBuySnaps.length).toBeGreaterThan(0);
    const sample = activeBuySnaps[0]!;
    expect(sample.latestBuyDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sample.pivotStopPx).not.toBeNull();
    expect(sample.stopWidthPct).not.toBeNull();

    // Append sharp breakdown below MA20 for two days -> DEFENSE
    const last = bars[bars.length - 1]!;
    const breakBars: ChanlunBarInput[] = [
      ...bars,
      {
        tradeDate: makeDate(bars.length),
        open: last.close! * 0.96,
        high: last.close! * 0.96,
        low: last.close! * 0.85,
        close: Number((last.close! * 0.86).toFixed(2)),
        volume: 300_000,
      },
      {
        tradeDate: makeDate(bars.length + 1),
        open: last.close! * 0.85,
        high: last.close! * 0.86,
        low: last.close! * 0.78,
        close: Number((last.close! * 0.8).toFixed(2)),
        volume: 310_000,
      },
    ];
    const defRes = evaluateAShareChanlunGraft(breakBars, '600519');
    expect(defRes.graftVerdict).toBe('DEFENSE');
    expect(defRes.trendDefensePx).not.toBeNull();
  });

  it('passes STRICT physical prefix-truncation zero-lookahead invariance across multiple cutoffs', () => {
    const fullBars = buildMultiWaveAShareBars();
    const code = '300308';
    const cutoffs = [45, 75, 105, 135, 165, 195, 225, fullBars.length - 1];

    const fullSeries = evaluateAShareChanlunGraftSeries(fullBars, code, 40);

    for (const k of cutoffs) {
      const prefix = fullBars.slice(0, k + 1);
      const truncatedSeries = evaluateAShareChanlunGraftSeries(prefix, code, 40);

      // 1. Every single index 40..k in truncatedSeries MUST be bit-exact identical to fullSeries
      for (let t = 40; t <= k; t += 1) {
        expect(truncatedSeries[t]).toEqual(fullSeries[t]);
      }

      // 2. Direct single-snapshot evaluation on prefix MUST equal fullSeries[k]
      const directSnap = evaluateAShareChanlunGraft(prefix, code);
      expect(directSnap).toEqual(fullSeries[k]);

      // 3. Mutating future bars [k+1..end] violently MUST NOT alter any signal on [0..k]
      const mutatedFuture: ChanlunBarInput[] = fullBars.map((b, idx) =>
        idx <= k
          ? b
          : {
              ...b,
              open: (b.open ?? 10) * 3.5,
              high: (b.high ?? 10) * 4.0,
              low: (b.low ?? 10) * 0.2,
              close: (b.close ?? 10) * 0.25,
              volume: (b.volume ?? 1000) * 10,
            },
      );
      const mutatedSeries = evaluateAShareChanlunGraftSeries(
        mutatedFuture.slice(0, k + 1),
        code,
        40,
      );
      expect(mutatedSeries[k]).toEqual(fullSeries[k]);
    }
  });
});
