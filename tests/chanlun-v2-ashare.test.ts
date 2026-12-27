import {
  analyzeAShareChanlunSeries,
  computeBoardAdaptiveStopPx,
  getAShareBoardTag,
  isAShareStName,
  type AShareChanlunSeriesAnalysis,
  type AShareChanlunSignal,
  type ChanlunBarInput,
} from '@/lib/chanlun/engine';
import {
  CHANLUN_BACKTEST_PRESETS,
  DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG,
  STAMP_DUTY_CUTOVER_DATE,
  STAMP_DUTY_POST_CUTOVER_RATE,
  STAMP_DUTY_PRE_CUTOVER_RATE,
  computeAShareV2TightGeneScore,
  computeCausalBreadthSeries,
  computeCausalReturnCorrelation60,
  createChanlunBacktestConfigFromPreset,
  evaluateAShareV2Regime,
  getAShareStampDutyRate,
  runAShareChanlunBacktest,
  selectV2PortfolioCandidates,
  type AShareBreadthPoint,
} from '@/lib/chanlun/backtest';

function makeTradingDate(idx: number, startYear = 2023, startMonth = 0, startDay = 3): string {
  const base = new Date(Date.UTC(startYear, startMonth, startDay));
  base.setUTCDate(base.getUTCDate() + Math.floor((idx * 7) / 5));
  return base.toISOString().slice(0, 10);
}

/**
 * Deterministic multi-swing A-share daily OHLCV + raw microstructure series.
 * Includes periodic limit-up / surge genes, liquid turnover/amount, and optional multiplicative QFQ scaling.
 */
function buildRichAShareSeries(
  count: number,
  options: {
    startPrice?: number;
    limitPct?: number;
    startYear?: number;
    startMonth?: number;
    startDay?: number;
    amountCny?: number;
    turnoverRate?: number;
    qfqFactor?: number;
    injectGeneSurges?: boolean;
  } = {},
): ChanlunBarInput[] {
  const startPrice = options.startPrice ?? 28;
  const limitPct = options.limitPct ?? 10;
  const amountCny = options.amountCny ?? 3.5e8;
  const baseTurn = options.turnoverRate ?? 3.2;
  const qfqFactor = options.qfqFactor ?? 1;
  const injectGeneSurges = options.injectGeneSurges ?? true;
  const bars: ChanlunBarInput[] = [];
  let prevRaw = startPrice;

  for (let i = 0; i < count; i += 1) {
    const tradeDate = makeTradingDate(
      i,
      options.startYear ?? 2023,
      options.startMonth ?? 0,
      options.startDay ?? 3,
    );
    const phase = i % 94;
    let drift = 0;
    if (phase < 16) drift = -0.015;
    else if (phase < 34) drift = 0.022;
    else if (phase < 48) drift = -0.011;
    else if (phase < 66) drift = 0.024;
    else if (phase < 78) drift = -0.01;
    else drift = 0.017;

    const wave = Math.sin(i * 0.48) * 0.014;
    const isGeneDay = injectGeneSurges && i > 15 && (phase === 24 || phase === 56);
    const rawRet = isGeneDay
      ? (limitPct / 100) * 0.85
      : Math.max(-(limitPct / 100) * 0.84, Math.min((limitPct / 100) * 0.84, drift + wave));

    const preCloseEx = Math.round(prevRaw * 100) / 100;
    const rawOpen = Math.max(2, Math.round(preCloseEx * (1 + rawRet * 0.25) * 100) / 100);
    const rawClose = Math.max(2, Math.round(preCloseEx * (1 + rawRet) * 100) / 100);
    const rawHigh = Math.round(
      Math.min(preCloseEx * (1 + limitPct / 100), Math.max(rawOpen, rawClose) * 1.015) * 100,
    ) / 100;
    const rawLow = Math.max(
      1.5,
      Math.round(Math.min(rawOpen, rawClose) * 0.985 * 100) / 100,
    );
    const volume = Math.round(
      1_400_000 * (isGeneDay ? 1.9 : rawClose > rawOpen ? 1.4 : 0.72),
    );
    const turnoverRate = Math.round(
      (baseTurn + (isGeneDay ? 2.5 : Math.abs(Math.sin(i * 0.3)) * 1.6)) * 100,
    ) / 100;

    bars.push({
      tradeDate,
      open: Math.round(rawOpen * qfqFactor * 10000) / 10000,
      high: Math.round(rawHigh * qfqFactor * 10000) / 10000,
      low: Math.round(rawLow * qfqFactor * 10000) / 10000,
      close: Math.round(rawClose * qfqFactor * 10000) / 10000,
      volume,
      turnoverRate,
      amount: amountCny,
      rawOpen,
      rawHigh,
      rawLow,
      rawClose,
      preCloseEx,
    });
    prevRaw = rawClose;
  }

  return bars;
}

function buildIndexBars(
  count: number,
  regimes: Array<{ start: number; end: number; ret: number }>,
  startYear = 2023,
  startMonth = 0,
  startDay = 3,
): ChanlunBarInput[] {
  const bars: ChanlunBarInput[] = [];
  let px = 3800;
  for (let i = 0; i < count; i += 1) {
    const tradeDate = makeTradingDate(i, startYear, startMonth, startDay);
    const match = regimes.find((r) => i >= r.start && i <= r.end);
    const ret = match ? match.ret : 0.004 + Math.sin(i * 0.2) * 0.002;
    const open = Math.round(px * 100) / 100;
    const close = Math.round(px * (1 + ret) * 100) / 100;
    bars.push({
      tradeDate,
      open,
      high: Math.round(Math.max(open, close) * 1.005 * 100) / 100,
      low: Math.round(Math.min(open, close) * 0.995 * 100) / 100,
      close,
      volume: 100_000_000,
    });
    px = close;
  }
  return bars;
}

function injectSyntheticSignal(
  series: AShareChanlunSeriesAnalysis,
  idx: number,
  sig: Partial<AShareChanlunSignal> & Pick<AShareChanlunSignal, 'kind' | 'label'>,
): AShareChanlunSeriesAnalysis {
  const bar = series.bars[idx]!;
  const state = series.dailyStates[idx]!;
  const fullSig: AShareChanlunSignal = {
    idx,
    pivotIdx: idx,
    date: bar.tradeDate,
    pivotDate: bar.tradeDate,
    kind: sig.kind,
    side: 'buy',
    label: sig.label,
    price: sig.price ?? bar.low,
    closePx: bar.close,
    pivotStopPx: sig.pivotStopPx ?? Math.round(bar.close * 0.93 * 100) / 100,
    structuralStopPx: sig.structuralStopPx ?? Math.round(bar.close * 0.93 * 100) / 100,
    trendDefensePx: sig.trendDefensePx ?? state.trendDefensePx,
    stopWidthPct: sig.stopWidthPct ?? 7,
  };
  const dailyStates = series.dailyStates.map((st, i) =>
    i === idx ? { ...st, buySignals: [...st.buySignals, fullSig] } : st,
  );
  return {
    ...series,
    dailyStates,
    signals: [...series.signals, fullSig],
  };
}

describe('A-Share-Native Chanlun V2 (Modules A–G)', () => {
  it('sets v2_ashare as default preset while preserving B0 / G1 / G3 presets intact', () => {
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.preset).toBe('v2_ashare');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.exitMode).toBe('ashare_swing_v2');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.stopLossMode).toBe('board_adaptive');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.maxStopLossPct).toBe('board_adaptive');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.regimeGateMode).toBe('v2_dual_breadth');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.buyTypes.b2s).toBe(false);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.buyTypes.b3a).toBe(false);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.buyTypes.b3b).toBe(true);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.buyTypes.zgBreakout).toBe(false);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.buyTypes.donchian20d).toBe(true);

    expect(CHANLUN_BACKTEST_PRESETS.b0_legacy.config.exitMode).toBe('chanlun_sell');
    expect(CHANLUN_BACKTEST_PRESETS.g1_graft.config.exitMode).toBe('trend_defense');
    expect(CHANLUN_BACKTEST_PRESETS.g3_breadth.config.regimeGateMode).toBe('g3_legacy');
    expect(getAShareBoardTag('600519')).toBe('10cm');
    expect(getAShareBoardTag('300308')).toBe('20cm');
    expect(getAShareBoardTag('688008')).toBe('20cm');
    expect(getAShareBoardTag('920001')).toBe('30cm');
    expect(isAShareStName('*ST某某')).toBe(true);
    expect(isAShareStName('退市海越')).toBe(true);
    expect(isAShareStName('中际旭创')).toBe(false);
  });

  it('passes bit-exact physical prefix-truncation zero-lookahead tests on BOTH 10cm & 20cm series (0 mismatches)', () => {
    const cases: Array<{ code: string; limitPct: number }> = [
      { code: '601138', limitPct: 10 },
      { code: '300308', limitPct: 20 },
    ];
    const evalStartIdx = 65;
    const cutIndices = [110, 175, 240];
    const presetIds = ['v2_ashare', 'g3_breadth', 'g1_graft', 'b0_legacy'] as const;

    for (const { code, limitPct } of cases) {
      const fullBars = buildRichAShareSeries(300, { startPrice: 32, limitPct });
      const csi300 = buildIndexBars(300, [{ start: 120, end: 170, ret: -0.008 }]);
      const chinext = buildIndexBars(300, [{ start: 115, end: 175, ret: -0.01 }]);
      const csi1000 = buildIndexBars(300, [{ start: 118, end: 172, ret: -0.009 }]);
      const fullBreadth = computeCausalBreadthSeries({
        csi300Bars: csi300,
        chinextBars: chinext,
        csi1000Bars: csi1000,
      });
      const fullSeries = analyzeAShareChanlunSeries(fullBars, code);

      for (const cutIdx of cutIndices) {
        const prefixBars = fullBars.slice(0, cutIdx + 1);
        const prefixSeries = analyzeAShareChanlunSeries(prefixBars, code);

        // Bar-level and causal state-level bit-exact match
        expect(prefixSeries.bars[cutIdx]).toEqual(fullSeries.bars[cutIdx]);
        expect(prefixSeries.dailyStates[cutIdx]).toEqual(fullSeries.dailyStates[cutIdx]);

        const prefixBreadth = computeCausalBreadthSeries({
          csi300Bars: csi300.slice(0, cutIdx + 1),
          chinextBars: chinext.slice(0, cutIdx + 1),
          csi1000Bars: csi1000.slice(0, cutIdx + 1),
        });

        for (const presetId of presetIds) {
          const cfg = createChanlunBacktestConfigFromPreset(presetId, { lookbackYears: 3 });
          const fullRes = runAShareChanlunBacktest(fullBars, code, cfg, {
            breadthSeries: fullBreadth,
            evalStartIdx,
            precomputedSeries: fullSeries,
          });
          const prefixRes = runAShareChanlunBacktest(prefixBars, code, cfg, {
            breadthSeries: prefixBreadth,
            evalStartIdx,
            precomputedSeries: prefixSeries,
          });

          const expectedLen = cutIdx - evalStartIdx + 1;
          expect(prefixRes.equityCurve).toHaveLength(expectedLen);
          for (let k = 0; k < expectedLen; k += 1) {
            expect(prefixRes.equityCurve[k]).toEqual(fullRes.equityCurve[k]);
          }
          expect(prefixRes.trades.filter((tr) => !tr.isOpen)).toEqual(
            fullRes.trades.filter((tr) => !tr.isOpen && tr.exitIdx <= cutIdx),
          );
          const cutDate = String(fullBars[cutIdx]!.tradeDate);
          expect(prefixRes.blockedEvents).toEqual(
            fullRes.blockedEvents.filter((ev) => ev.date <= cutDate),
          );
        }
      }
    }
  });

  it('fixes the 1/1p bottom-divergence twoBelowMa20 immediate-whipsaw bug in ashare_swing_v2', () => {
    // Build a series where bars 0..79 trend steadily down so close < MA20 cleanly on bar 79..84,
    // then rebounds +14% by bar 88 with a bearish take-profit bar on bar 88.
    const bars: ChanlunBarInput[] = [];
    let px = 40;
    for (let i = 0; i < 105; i += 1) {
      const tradeDate = makeTradingDate(i, 2024, 0, 2);
      let nextPx = px;
      if (i < 80) {
        nextPx = Math.max(15, px * 0.992);
      } else if (i <= 83) {
        // Entry at bar 80 open (~21.1), stays BELOW MA20 (~23.1) for days 1..3!
        nextPx = px * 1.003;
      } else if (i <= 87) {
        // Strong bottom-divergence rebound (+3.5%/day)
        nextPx = px * 1.036;
      } else if (i === 88) {
        // Bearish close after >11% gain -> triggers 一买反弹止盈
        nextPx = px * 0.992;
      } else {
        nextPx = px * 0.998;
      }
      const open = Math.round((i === 88 ? px * 1.01 : (px + nextPx) / 2) * 100) / 100;
      const close = Math.round(nextPx * 100) / 100;
      const high = Math.round(Math.max(open, close) * 1.01 * 100) / 100;
      const low = Math.round(Math.min(open, close) * 0.99 * 100) / 100;
      bars.push({
        tradeDate,
        open,
        high,
        low,
        close,
        volume: 1_500_000,
        amount: 3e8,
        turnoverRate: 3.0,
      });
      px = close;
    }

    const rawSeries = analyzeAShareChanlunSeries(bars, '600519');
    // Inject a confirmed `1` buy signal at bar 79 (strictly below MA20)
    expect(rawSeries.bars[79]!.close).toBeLessThan(rawSeries.bars[79]!.ma20!);
    expect(rawSeries.bars[81]!.close).toBeLessThan(rawSeries.bars[81]!.ma20!);
    const seriesWithB1 = injectSyntheticSignal(rawSeries, 79, {
      kind: '1',
      label: '一买',
      price: rawSeries.bars[79]!.low,
      pivotStopPx: Math.round(rawSeries.bars[79]!.close * 0.91 * 100) / 100,
      stopWidthPct: 9,
    });

    // Legacy trend_defense: immediately whipsawed out on day 2 by 连破MA20趋势防守!
    const legacyCfg = createChanlunBacktestConfigFromPreset('g1_graft', {
      buyTypes: {
        b1: true,
        b2: false,
        b2s: false,
        b3: false,
        firstYin: false,
        breakout: false,
      },
      enableBreadthGate: false,
    });
    const legacyRes = runAShareChanlunBacktest(bars, '600519', legacyCfg, {
      evalStartIdx: 75,
      precomputedSeries: seriesWithB1,
    });
    expect(legacyRes.trades.length).toBeGreaterThanOrEqual(1);
    const legacyB1 = legacyRes.trades.find((tr) => tr.entryIdx === 80);
    expect(legacyB1).toBeDefined();
    expect(legacyB1!.exitReason).toBe('连破MA20趋势防守');
    expect(legacyB1!.holdDays).toBeLessThanOrEqual(2);

    // Upgraded ashare_swing_v2: NOT stopped out on day 2; rides rebound to profit exit!
    const v2Cfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      buyTypes: {
        b1: true,
        b2: false,
        b2s: false,
        b3: false,
        b3a: false,
        b3b: false,
        firstYin: false,
        breakout: false,
        zgBreakout: false,
        donchian20d: false,
      },
      enableBreadthGate: false,
    });
    const v2Res = runAShareChanlunBacktest(bars, '600519', v2Cfg, {
      evalStartIdx: 75,
      precomputedSeries: seriesWithB1,
    });
    const v2B1 = v2Res.trades.find((tr) => tr.entryIdx === 80);
    expect(v2B1).toBeDefined();
    expect(v2B1!.exitReason).not.toBe('连破MA20趋势防守');
    expect(v2B1!.holdDays).toBeGreaterThanOrEqual(5);
    expect(v2B1!.returnPct).toBeGreaterThan(legacyB1!.returnPct);
  });

  it('enforces historical A-share stamp duty cutover (2023-08-25 = 0.10% vs 2023-08-28 = 0.05%)', () => {
    expect(getAShareStampDutyRate('2023-08-25')).toBe(STAMP_DUTY_PRE_CUTOVER_RATE);
    expect(getAShareStampDutyRate(STAMP_DUTY_CUTOVER_DATE)).toBe(STAMP_DUTY_POST_CUTOVER_RATE);
    expect(getAShareStampDutyRate('2024-05-10')).toBe(STAMP_DUTY_POST_CUTOVER_RATE);
    expect(getAShareStampDutyRate('2023-08-25', 0.0005, false)).toBe(0.0005);

    // Build two identical flat price sequences exiting on 2023-08-25 vs 2023-08-28
    const makeSpan = (dates: string[]): ChanlunBarInput[] =>
      dates.map((tradeDate, i) => ({
        tradeDate,
        open: 20,
        high: 20.3,
        low: 19.7,
        close: i === 65 ? 17.5 : 20, // hard stop hit at bar 65 -> exits on bar 66 open
        volume: 1_500_000,
        amount: 3e8,
        turnoverRate: 3,
      }));

    // Construct explicit trading dates ending around 2023-08-25 and 2023-08-28
    const preDates: string[] = [];
    for (let i = 0; i < 66; i += 1) {
      const d = new Date(Date.UTC(2023, 5, 1 + i));
      preDates.push(d.toISOString().slice(0, 10));
    }
    preDates.push('2023-08-25', '2023-08-28');

    const postDates = [...preDates.slice(0, 66), '2023-08-28', '2023-08-29'];

    const barsPre = makeSpan(preDates);
    const barsPost = makeSpan(postDates);
    const seriesPre = injectSyntheticSignal(
      analyzeAShareChanlunSeries(barsPre, '600519'),
      62,
      { kind: '1', label: '一买', pivotStopPx: 18.4, stopWidthPct: 8 },
    );
    const seriesPost = injectSyntheticSignal(
      analyzeAShareChanlunSeries(barsPost, '600519'),
      62,
      { kind: '1', label: '一买', pivotStopPx: 18.4, stopWidthPct: 8 },
    );

    const cfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      enableBreadthGate: false,
      enableGeneFilter: false,
      enableClimaxGuard: false,
      stopLossMode: 'pivot_bottom',
    });

    const resPre = runAShareChanlunBacktest(barsPre, '600519', cfg, {
      evalStartIdx: 60,
      precomputedSeries: seriesPre,
    });
    const resPost = runAShareChanlunBacktest(barsPost, '600519', cfg, {
      evalStartIdx: 60,
      precomputedSeries: seriesPost,
    });

    const trPre = resPre.trades.find((tr) => !tr.isOpen);
    const trPost = resPost.trades.find((tr) => !tr.isOpen);
    expect(trPre?.exitDate).toBe('2023-08-25');
    expect(trPost?.exitDate).toBe('2023-08-28');
    expect(trPre?.stampDutyRate).toBe(0.001);
    expect(trPost?.stampDutyRate).toBe(0.0005);
    expect(resPre.kpis.stampDutyPreCutoverTrades).toBe(1);
    expect(resPost.kpis.stampDutyPostCutoverTrades).toBe(1);
    // Pre-cutover return must be ~0.05% lower due to double stamp duty (0.10% vs 0.05%)
    expect(trPost!.returnPct - trPre!.returnPct).toBeCloseTo(0.05, 2);
  });

  it('rejects raw limit-up open buys and defers locked limit-down sells with extra gap loss tracking', () => {
    // Use qfqFactor = 0.65 (e.g. post-dividend multiplicative scaling) to verify raw cent-rounded limit detection!
    const bars = buildRichAShareSeries(110, {
      startPrice: 20,
      limitPct: 10,
      qfqFactor: 0.65,
    });

    // Scenario 1: Inject buy signal at bar 70, and make bar 71 open at exact raw +10% limit-up
    const prevRaw70 = bars[70]!.rawClose!;
    const rawZt71 = Math.round(prevRaw70 * 110) / 100;
    bars[71] = {
      ...bars[71]!,
      rawOpen: rawZt71,
      rawHigh: rawZt71,
      rawLow: Math.round(prevRaw70 * 107) / 100, // opens at limit-up, even dips intraday
      rawClose: rawZt71,
      preCloseEx: prevRaw70,
      open: Math.round(rawZt71 * 0.65 * 10000) / 10000,
      high: Math.round(rawZt71 * 0.65 * 10000) / 10000,
      low: Math.round(prevRaw70 * 1.07 * 0.65 * 10000) / 10000,
      close: Math.round(rawZt71 * 0.65 * 10000) / 10000,
    };

    // Scenario 2: Inject buy signal at bar 75 -> enters bar 76 -> hard stop hit at bar 78 ->
    // bar 79 locked one-word limit-down (defers!) -> bar 80 opens another -6% lower!
    const baseRaw78 = bars[77]!.rawClose!;
    const stopHitRaw78 = Math.round(baseRaw78 * 0.85 * 100) / 100;
    bars[78] = {
      ...bars[78]!,
      rawOpen: baseRaw78,
      rawHigh: baseRaw78,
      rawLow: stopHitRaw78,
      rawClose: stopHitRaw78,
      preCloseEx: baseRaw78,
      open: Math.round(baseRaw78 * 0.65 * 10000) / 10000,
      high: Math.round(baseRaw78 * 0.65 * 10000) / 10000,
      low: Math.round(stopHitRaw78 * 0.65 * 10000) / 10000,
      close: Math.round(stopHitRaw78 * 0.65 * 10000) / 10000,
    };
    const rawDt79 = Math.round(stopHitRaw78 * 90) / 100;
    bars[79] = {
      ...bars[79]!,
      rawOpen: rawDt79,
      rawHigh: rawDt79,
      rawLow: rawDt79,
      rawClose: rawDt79,
      preCloseEx: stopHitRaw78,
      open: Math.round(rawDt79 * 0.65 * 10000) / 10000,
      high: Math.round(rawDt79 * 0.65 * 10000) / 10000,
      low: Math.round(rawDt79 * 0.65 * 10000) / 10000,
      close: Math.round(rawDt79 * 0.65 * 10000) / 10000,
    };
    const gapDownRaw80 = Math.round(rawDt79 * 0.94 * 100) / 100;
    bars[80] = {
      ...bars[80]!,
      rawOpen: gapDownRaw80,
      rawHigh: Math.round(rawDt79 * 0.98 * 100) / 100,
      rawLow: gapDownRaw80,
      rawClose: Math.round(rawDt79 * 0.95 * 100) / 100,
      preCloseEx: rawDt79,
      open: Math.round(gapDownRaw80 * 0.65 * 10000) / 10000,
      high: Math.round(rawDt79 * 0.98 * 0.65 * 10000) / 10000,
      low: Math.round(gapDownRaw80 * 0.65 * 10000) / 10000,
      close: Math.round(rawDt79 * 0.95 * 0.65 * 10000) / 10000,
    };

    let series = analyzeAShareChanlunSeries(bars, '600519');
    expect(series.bars[71]!.isLimitUpOpen).toBe(true);
    expect(series.bars[79]!.isLockedLimitDown).toBe(true);

    series = injectSyntheticSignal(series, 70, { kind: '2', label: '二买' });
    series = injectSyntheticSignal(series, 75, { kind: '2', label: '二买' });

    const cfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      buyTypes: {
        b1: false,
        b2: true,
        b2s: false,
        b3: false,
        b3a: false,
        b3b: false,
        firstYin: false,
        breakout: false,
        zgBreakout: false,
        donchian20d: false,
      },
      enableBreadthGate: false,
      enableGeneFilter: false,
      enableClimaxGuard: false,
    });

    const res = runAShareChanlunBacktest(bars, '600519', cfg, {
      evalStartIdx: 68,
      precomputedSeries: series,
    });

    expect(res.kpis.limitUpBlockedCount).toBeGreaterThanOrEqual(1);
    expect(res.blockedEvents.some((ev) => ev.kind === 'limit_up_block' && ev.idx === 71)).toBe(true);
    expect(res.kpis.limitDownDeferredCount).toBeGreaterThanOrEqual(1);
    expect(res.kpis.limitDownDeferredExits).toBeGreaterThanOrEqual(1);
    expect(res.kpis.limitDownExtraGapLossPct).toBeLessThan(-4);
    expect(res.blockedEvents.some((ev) => ev.kind === 'limit_down_defer' && ev.idx === 79)).toBe(true);
  });

  it('enforces board-adaptive stops (10cm max 14% / 2.3x ATR vs 20cm max 20% / 2.8x ATR)', () => {
    const s10 = computeBoardAdaptiveStopPx({
      close: 100,
      atr14: 4,
      limitPct: 10,
      pivotStopPx: 88,
      isB1: false,
    });
    const s20 = computeBoardAdaptiveStopPx({
      close: 100,
      atr14: 4,
      limitPct: 20,
      pivotStopPx: 88,
      isB1: false,
    });
    expect(s10.maxStopLossPct).toBe(14);
    expect(s10.stopPx).toBe(90.8); // max(100 - 2.3*4 = 90.8, 88)
    expect(s20.maxStopLossPct).toBe(20);
    expect(s20.stopPx).toBe(88.8); // max(100 - 2.8*4 = 88.8, 88)

    // 1/1p clamp bounds: [0.88c, 0.94c] for 10cm, [0.82c, 0.94c] for 20cm
    const b1_10 = computeBoardAdaptiveStopPx({
      close: 100,
      atr14: 10,
      limitPct: 10,
      pivotPrice: 80,
      isB1: true,
    });
    const b1_20 = computeBoardAdaptiveStopPx({
      close: 100,
      atr14: 10,
      limitPct: 20,
      pivotPrice: 80,
      isB1: true,
    });
    expect(b1_10.stopPx).toBe(88);
    expect(b1_20.stopPx).toBe(82);

    // In backtest: a 16% stop width is rejected on 10cm (cap 14%) but accepted on 20cm (cap 20%)
    const bars = buildRichAShareSeries(90, { startPrice: 50, limitPct: 20 });
    const base10 = injectSyntheticSignal(analyzeAShareChanlunSeries(bars, '600519'), 70, {
      kind: '2',
      label: '二买',
      pivotStopPx: Math.round(bars[70]!.close! * 0.84 * 100) / 100, // 16% wide
      structuralStopPx: Math.round(bars[70]!.close! * 0.84 * 100) / 100,
      stopWidthPct: 16,
    });
    const base20 = injectSyntheticSignal(analyzeAShareChanlunSeries(bars, '300308'), 70, {
      kind: '2',
      label: '二买',
      pivotStopPx: Math.round(bars[70]!.close! * 0.84 * 100) / 100, // 16% wide
      structuralStopPx: Math.round(bars[70]!.close! * 0.84 * 100) / 100,
      stopWidthPct: 16,
    });
    const cfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      buyTypes: {
        b1: false,
        b2: true,
        b2s: false,
        b3: false,
        b3a: false,
        b3b: false,
        firstYin: false,
        breakout: false,
        zgBreakout: false,
        donchian20d: false,
      },
      stopLossMode: 'pivot_bottom',
      maxStopLossPct: 'board_adaptive',
      enableBreadthGate: false,
      enableGeneFilter: false,
      enableClimaxGuard: false,
    });

    const res10 = runAShareChanlunBacktest(bars, '600519', cfg, {
      evalStartIdx: 68,
      precomputedSeries: base10,
    });
    const res20 = runAShareChanlunBacktest(bars, '300308', cfg, {
      evalStartIdx: 68,
      precomputedSeries: base20,
    });

    expect(res10.blockedEvents.some((ev) => ev.kind === 'stop_too_wide' && ev.idx === 70)).toBe(true);
    expect(res20.blockedEvents.some((ev) => ev.kind === 'stop_too_wide' && ev.idx === 70)).toBe(false);
    expect(res20.trades.some((tr) => tr.entryIdx === 71)).toBe(true);
  });

  it('blocks high-zone exploded-board & climax-volume traps for trend entries while strictly exempting 1/1p', () => {
    // Ramp up >22% over 10 days (hiZone for 10cm), then inject exploded limit-up on bar 75!
    const bars: ChanlunBarInput[] = [];
    let px = 10;
    for (let i = 0; i < 90; i += 1) {
      const tradeDate = makeTradingDate(i, 2024, 2, 1);
      const preCloseEx = Math.round(px * 100) / 100;
      if (i === 75) {
        const zt = Math.round(preCloseEx * 110) / 100;
        const close = Math.round(preCloseEx * 104) / 100; // touched +10% limit-up then fell back -> 炸板!
        bars.push({
          tradeDate,
          open: Math.round(preCloseEx * 103) / 100,
          high: zt,
          low: Math.round(preCloseEx * 101) / 100,
          close,
          volume: 4_000_000,
          amount: 4e8,
          turnoverRate: 12,
          rawOpen: Math.round(preCloseEx * 103) / 100,
          rawHigh: zt,
          rawLow: Math.round(preCloseEx * 101) / 100,
          rawClose: close,
          preCloseEx,
        });
        px = close;
      } else {
        const ret = i >= 65 && i < 75 ? 0.025 : 0.002;
        const close = Math.round(preCloseEx * (1 + ret) * 100) / 100;
        bars.push({
          tradeDate,
          open: preCloseEx,
          high: Math.round(close * 1.01 * 100) / 100,
          low: Math.round(preCloseEx * 0.99 * 100) / 100,
          close,
          volume: 1_000_000,
          amount: 3e8,
          turnoverRate: 3,
          rawOpen: preCloseEx,
          rawHigh: Math.round(close * 1.01 * 100) / 100,
          rawLow: Math.round(preCloseEx * 0.99 * 100) / 100,
          rawClose: close,
          preCloseEx,
        });
        px = close;
      }
    }

    const rawSeries = analyzeAShareChanlunSeries(bars, '600519');
    expect(rawSeries.bars[75]!.isExplodedLimitUp).toBe(true);
    expect(rawSeries.dailyStates[75]!.hiZone).toBe(true);
    expect(rawSeries.dailyStates[75]!.climaxTrap).toBe(true);

    // Trend signal (`donchian_20d`) on bar 75 -> MUST be blocked by climax guard
    const withTrend = injectSyntheticSignal(rawSeries, 75, {
      kind: 'donchian_20d',
      label: '20D放量突破',
    });
    const trendCfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      buyTypes: {
        b1: false,
        b2: false,
        b2s: false,
        b3: false,
        b3a: false,
        b3b: false,
        firstYin: false,
        breakout: true,
        zgBreakout: false,
        donchian20d: true,
      },
      enableBreadthGate: false,
      enableGeneFilter: false,
      enableClimaxGuard: true,
    });
    const trendRes = runAShareChanlunBacktest(bars, '600519', trendCfg, {
      evalStartIdx: 72,
      precomputedSeries: withTrend,
    });
    expect(trendRes.kpis.climaxTrapBlockedCount).toBeGreaterThanOrEqual(1);
    expect(trendRes.blockedEvents.some((ev) => ev.kind === 'climax_trap' && ev.idx === 75)).toBe(true);
    expect(trendRes.trades.some((tr) => tr.entryIdx === 76)).toBe(false);

    // 1/1p signal on bar 75 -> MUST be EXEMPT from climax guard!
    const withB1 = injectSyntheticSignal(rawSeries, 75, {
      kind: '1p',
      label: '盘背一买',
    });
    const b1Cfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      buyTypes: {
        b1: true,
        b2: false,
        b2s: false,
        b3: false,
        b3a: false,
        b3b: false,
        firstYin: false,
        breakout: false,
        zgBreakout: false,
        donchian20d: false,
      },
      enableBreadthGate: false,
      enableGeneFilter: false,
      enableClimaxGuard: true,
    });
    const b1Res = runAShareChanlunBacktest(bars, '600519', b1Cfg, {
      evalStartIdx: 72,
      precomputedSeries: withB1,
    });
    expect(b1Res.kpis.climaxTrapBlockedCount).toBe(0);
    expect(b1Res.trades.some((tr) => tr.entryIdx === 76)).toBe(true);
  });

  it('enforces 20-day limit-up/surge gene (sg20 >= 1) and midpoint support (>= lastGeneMid * 0.985)', () => {
    // 1. Flat series with NO surge/limit-up gene in past 20 bars -> blocked by gene_filter
    const flatBars = buildRichAShareSeries(95, {
      startPrice: 20,
      limitPct: 10,
      injectGeneSurges: false,
    });
    // Clamp all daily moves to <= 3% so sg20 === 0 guaranteed
    for (let i = 1; i < flatBars.length; i += 1) {
      const prev = flatBars[i - 1]!.close!;
      const c = Math.round(prev * (1 + (i % 2 === 0 ? 0.01 : -0.008)) * 100) / 100;
      flatBars[i] = {
        ...flatBars[i]!,
        open: prev,
        high: Math.round(Math.max(prev, c) * 1.005 * 100) / 100,
        low: Math.round(Math.min(prev, c) * 0.995 * 100) / 100,
        close: c,
        rawOpen: prev,
        rawHigh: Math.round(Math.max(prev, c) * 1.005 * 100) / 100,
        rawLow: Math.round(Math.min(prev, c) * 0.995 * 100) / 100,
        rawClose: c,
        preCloseEx: prev,
      };
    }

    const noGeneSeries = injectSyntheticSignal(
      analyzeAShareChanlunSeries(flatBars, '600519'),
      75,
      { kind: 'first_yin_pullback', label: '缩量首阴' },
    );
    expect(noGeneSeries.dailyStates[75]!.strongGeneCount20).toBe(0);

    const cfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      buyTypes: {
        b1: false,
        b2: false,
        b2s: false,
        b3: false,
        b3a: false,
        b3b: false,
        firstYin: true,
        breakout: false,
        zgBreakout: false,
        donchian20d: false,
      },
      enableBreadthGate: false,
      enableClimaxGuard: false,
      enableGeneFilter: true,
    });
    const noGeneRes = runAShareChanlunBacktest(flatBars, '600519', cfg, {
      evalStartIdx: 70,
      precomputedSeries: noGeneSeries,
    });
    expect(noGeneRes.kpis.geneFilteredCount).toBeGreaterThanOrEqual(1);
    expect(noGeneRes.trades.some((tr) => tr.entryIdx === 76)).toBe(false);

    // 2. Inject a +10% limit-up gene bar at idx 72 (open 20.0 -> close 22.0 => midpoint = 21.0)
    const geneBarsHold = flatBars.map((b) => ({ ...b }));
    geneBarsHold[71] = { ...geneBarsHold[71]!, close: 20, rawClose: 20 };
    geneBarsHold[72] = {
      ...geneBarsHold[72]!,
      open: 20,
      high: 22,
      low: 20,
      close: 22,
      rawOpen: 20,
      rawHigh: 22,
      rawLow: 20,
      rawClose: 22,
      preCloseEx: 20,
    };
    geneBarsHold[75] = {
      ...geneBarsHold[75]!,
      open: 21.6,
      high: 21.8,
      low: 21.0,
      close: 21.2, // >= 21.0 * 0.985 = 20.685 -> holds midpoint!
      rawOpen: 21.6,
      rawHigh: 21.8,
      rawLow: 21.0,
      rawClose: 21.2,
      preCloseEx: geneBarsHold[74]!.rawClose,
    };
    const holdSeries = injectSyntheticSignal(
      analyzeAShareChanlunSeries(geneBarsHold, '600519'),
      75,
      { kind: 'first_yin_pullback', label: '缩量首阴' },
    );
    expect(holdSeries.dailyStates[75]!.strongGeneCount20).toBe(1);
    expect(holdSeries.dailyStates[75]!.holdsGeneMid).toBe(true);
    const holdRes = runAShareChanlunBacktest(geneBarsHold, '600519', cfg, {
      evalStartIdx: 74,
      precomputedSeries: holdSeries,
    });
    expect(holdRes.trades.some((tr) => tr.entryIdx === 76)).toBe(true);

    // 3. Same gene bar, but bar 75 breaks below midpoint * 0.985 (close = 20.2 < 20.685) -> blocked!
    const geneBarsBroken = geneBarsHold.map((b) => ({ ...b }));
    geneBarsBroken[75] = {
      ...geneBarsBroken[75]!,
      close: 20.2,
      low: 20.1,
      rawClose: 20.2,
      rawLow: 20.1,
    };
    const brokenSeries = injectSyntheticSignal(
      analyzeAShareChanlunSeries(geneBarsBroken, '600519'),
      75,
      { kind: 'first_yin_pullback', label: '缩量首阴' },
    );
    expect(brokenSeries.dailyStates[75]!.holdsGeneMid).toBe(false);
    const brokenRes = runAShareChanlunBacktest(geneBarsBroken, '600519', cfg, {
      evalStartIdx: 74,
      precomputedSeries: brokenSeries,
    });
    expect(brokenRes.kpis.geneFilteredCount).toBeGreaterThanOrEqual(1);
    expect(brokenRes.trades.some((tr) => tr.entryIdx === 76)).toBe(false);
  });

  it('evaluates V2 dual-index regime tiers (ATTACK/SELECTIVE/ICE_RECOVERY/FREEZE), hygiene filters, and Module G correlation cap', () => {
    const basePt: AShareBreadthPoint = {
      date: '2025-05-06',
      regime: 'RISK_ON',
      budgetMultiplier: 1,
      pillarsPassed: 3,
      pillarsEvaluated: 3,
      csi300Above20: true,
      csi300Above50: true,
      chinextAbove20: true,
      chinextAbove50: true,
      csi1000Above20: true,
      csi1000Above50: true,
      pctAboveMa20: 0.62,
      limitUpCount: 70,
      limitDownCount: 5,
      explodedRate: 0.25,
      isIceRecovery: false,
    };

    // ATTACK (both boards bull, breadth >= 0.38, no expPanic)
    const attack = evaluateAShareV2Regime(basePt, '10cm');
    expect(attack.tier).toBe('ATTACK');
    expect(attack.weightMultiplier).toBe(1);
    expect(attack.allowOwnTrend).toBe(true);

    // SELECTIVE (only 10cm bull, 20cm bear -> 10cm allowed at 50%, 20cm blocked!)
    const selectivePt: AShareBreadthPoint = {
      ...basePt,
      chinextAbove20: false,
      chinextAbove50: false,
      csi1000Above20: false,
      csi1000Above50: false,
      pctAboveMa20: 0.45,
    };
    const sel10 = evaluateAShareV2Regime(selectivePt, '10cm');
    const sel20 = evaluateAShareV2Regime(selectivePt, '20cm');
    expect(sel10.tier).toBe('SELECTIVE');
    expect(sel10.weightMultiplier).toBe(0.5);
    expect(sel10.allowOwnTrend).toBe(true);
    expect(sel20.allowOwnTrend).toBe(false);

    // ICE_RECOVERY (pctAboveMa20 < 0.20 -> 67%, 1/1p ONLY)
    const icePt: AShareBreadthPoint = {
      ...basePt,
      csi300Above20: false,
      csi300Above50: false,
      chinextAbove20: false,
      chinextAbove50: false,
      csi1000Above20: false,
      csi1000Above50: false,
      pctAboveMa20: 0.16,
    };
    const ice = evaluateAShareV2Regime(icePt, '20cm');
    expect(ice.tier).toBe('ICE_RECOVERY');
    expect(ice.weightMultiplier).toBe(0.67);
    expect(ice.allowIceB1).toBe(true);
    expect(ice.allowOwnTrend).toBe(false);
    expect(ice.bearFreeze).toBe(true);

    // FREEZE (bear grind with pctAboveMa20 = 0.28 -> 0% new entries!)
    const freezePt: AShareBreadthPoint = {
      ...icePt,
      pctAboveMa20: 0.28,
      isIceRecovery: false,
    };
    const freeze = evaluateAShareV2Regime(freezePt, '10cm');
    expect(freeze.tier).toBe('FREEZE');
    expect(freeze.weightMultiplier).toBe(0);
    expect(freeze.allowIceB1).toBe(false);
    expect(freeze.allowOwnTrend).toBe(false);

    // Exploded-board panic veto (explodedRate >= 0.65 && ld >= lu -> FREEZE!)
    const panic = evaluateAShareV2Regime(
      { ...basePt, explodedRate: 0.72, limitUpCount: 15, limitDownCount: 25 },
      '10cm',
    );
    expect(panic.expPanic).toBe(true);
    expect(panic.tier).toBe('FREEZE');
    expect(panic.weightMultiplier).toBe(0);

    // Universe hygiene: ST stock blocked
    const bars = buildRichAShareSeries(85, { startPrice: 20, limitPct: 10, amountCny: 5e7, turnoverRate: 0.8 });
    const stSeries = injectSyntheticSignal(analyzeAShareChanlunSeries(bars, '600519', { stockName: '*ST测试' }), 70, {
      kind: '2',
      label: '二买',
    });
    const stRes = runAShareChanlunBacktest(
      bars,
      '600519',
      createChanlunBacktestConfigFromPreset('v2_ashare', {
        enableBreadthGate: false,
        enableGeneFilter: false,
        enableClimaxGuard: false,
      }),
      { evalStartIdx: 68, precomputedSeries: stSeries, stockName: '*ST测试' },
    );
    expect(stRes.kpis.hygieneFilteredCount).toBeGreaterThanOrEqual(1);
    expect(stRes.trades).toHaveLength(0);

    // Module G: TightGene scoring + corr60 <= 0.72 selector
    const scoreB1 = computeAShareV2TightGeneScore({
      kind: '1p',
      close: 20,
      stopWidthPct: 8,
      rs60: -0.25,
      luCount20: 0,
      strongGeneCount20: 0,
      lastGeneMid: null,
      pullbackVolToGene: null,
      avgAmt20: 3e8,
    });
    const scoreTrend = computeAShareV2TightGeneScore({
      kind: 'donchian_20d',
      close: 22,
      stopWidthPct: 8,
      rs60: 0.18,
      luCount20: 1,
      strongGeneCount20: 2,
      lastGeneMid: 21,
      pullbackVolToGene: 0.55,
      avgAmt20: 3e8,
    });
    expect(scoreB1).toBeGreaterThan(10);
    expect(scoreTrend).toBeGreaterThan(3);

    const retBase = Array.from({ length: 60 }, (_, i) => Math.sin(i * 0.4) * 0.03);
    const retTwin = retBase.map((v) => v * 0.98 + 0.001);
    const retOrth = Array.from({ length: 60 }, (_, i) => Math.cos(i * 0.4) * 0.03);
    expect(computeCausalReturnCorrelation60(retBase, retTwin)).toBeGreaterThan(0.95);
    expect(Math.abs(computeCausalReturnCorrelation60(retBase, retOrth))).toBeLessThan(0.2);

    const picked = selectV2PortfolioCandidates(
      [
        { code: '300308', score: 4.5, trailingReturns: retTwin },
        { code: '601138', score: 4.1, trailingReturns: retOrth },
      ],
      [{ code: '600519', trailingReturns: retBase }],
      { maxSlots: 6, maxCorr60: 0.72 },
    );
    expect(picked.rejectedForCorrelation.map((x) => x.code)).toEqual(['300308']);
    expect(picked.selected.map((x) => x.code)).toEqual(['601138']);
  });
});
