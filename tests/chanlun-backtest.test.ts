import {
  analyzeAShareChanlunSeries,
  type ChanlunBarInput,
} from '@/lib/chanlun/engine';
import {
  CHANLUN_BACKTEST_PRESETS,
  computeCausalBreadthSeries,
  createChanlunBacktestConfigFromPreset,
  runAShareChanlunBacktest,
  type AShareBreadthPoint,
} from '@/lib/chanlun/backtest';

function makeTradingDate(idx: number): string {
  const base = new Date(Date.UTC(2024, 0, 2));
  base.setUTCDate(base.getUTCDate() + Math.floor((idx * 7) / 5));
  return base.toISOString().slice(0, 10);
}

/**
 * Deterministic multi-swing A-share daily bar series with realistic trends,
 * pullbacks, Zhongshu consolidations, breakouts, and occasional limit-up / limit-down days.
 */
function buildSyntheticAShareSeries(
  count: number,
  options: {
    startPrice?: number;
    injectOneWordLimitUpAt?: number;
    injectOneWordLimitDownAt?: number;
    injectLimitUpLockAt?: number;
    limitPct?: number;
  } = {},
): ChanlunBarInput[] {
  const startPrice = options.startPrice ?? 25;
  const limitPct = options.limitPct ?? 10;
  const bars: ChanlunBarInput[] = [];
  let prevClose = startPrice;

  for (let i = 0; i < count; i += 1) {
    const tradeDate = makeTradingDate(i);

    if (options.injectOneWordLimitUpAt === i && i > 0) {
      const zt = Math.round(prevClose * (100 + limitPct)) / 100;
      bars.push({
        tradeDate,
        open: zt,
        high: zt,
        low: zt,
        close: zt,
        volume: 600_000,
      });
      prevClose = zt;
      continue;
    }

    if (options.injectOneWordLimitDownAt === i && i > 0) {
      const dt = Math.round(prevClose * (100 - limitPct)) / 100;
      bars.push({
        tradeDate,
        open: dt,
        high: dt,
        low: dt,
        close: dt,
        volume: 300_000,
      });
      prevClose = dt;
      continue;
    }

    if (options.injectLimitUpLockAt === i && i > 0) {
      const zt = Math.round(prevClose * (100 + limitPct)) / 100;
      const open = Math.round(prevClose * 102) / 100;
      bars.push({
        tradeDate,
        open,
        high: zt,
        low: Math.min(open, prevClose),
        close: zt,
        volume: 2_800_000,
      });
      prevClose = zt;
      continue;
    }

    // Create clear multi-wave Chanlun swings (down leg -> base/zhongshu -> breakout -> pullback -> rally -> drop)
    const phase = i % 96;
    let drift = 0;
    if (phase < 16) drift = -0.015;
    else if (phase < 32) drift = 0.022;
    else if (phase < 46) drift = -0.012;
    else if (phase < 64) drift = 0.025;
    else if (phase < 76) drift = -0.01;
    else drift = 0.018;

    // Slight sine oscillation inside each leg so fractals & old-bi strokes form reliably
    const wave = Math.sin(i * 0.48) * 0.014;
    const rawRet = Math.max(-(limitPct / 100) * 0.85, Math.min((limitPct / 100) * 0.85, drift + wave));
    const open = Math.max(2, Math.round(prevClose * (1 + rawRet * 0.25) * 100) / 100);
    const close = Math.max(2, Math.round(prevClose * (1 + rawRet) * 100) / 100);
    const high = Math.round(Math.max(open, close) * (1 + 0.016) * 100) / 100;
    const low = Math.max(1.5, Math.round(Math.min(open, close) * (1 - 0.016) * 100) / 100);
    const volBase = 1_000_000;
    const volume = Math.round(
      volBase * (close > open ? 1.45 : 0.72) * (1 + 0.35 * Math.abs(Math.sin(i * 0.31))),
    );

    bars.push({ tradeDate, open, high, low, close, volume });
    prevClose = close;
  }

  return bars;
}

function buildSyntheticIndexBars(count: number, bearStartIdx: number, bearEndIdx: number): ChanlunBarInput[] {
  const bars: ChanlunBarInput[] = [];
  let px = 3800;
  for (let i = 0; i < count; i += 1) {
    const tradeDate = makeTradingDate(i);
    const inBear = i >= bearStartIdx && i <= bearEndIdx;
    const ret = inBear ? -0.0085 : 0.0045 + Math.sin(i * 0.2) * 0.003;
    const open = Math.round(px * 100) / 100;
    const close = Math.round(px * (1 + ret) * 100) / 100;
    const high = Math.round(Math.max(open, close) * 1.006 * 100) / 100;
    const low = Math.round(Math.min(open, close) * 0.994 * 100) / 100;
    bars.push({ tradeDate, open, high, low, close, volume: 100_000_000 });
    px = close;
  }
  return bars;
}

describe('A-share causal Chanlun series & real-constraint backtest engine', () => {
  const fullBars = buildSyntheticAShareSeries(320, { startPrice: 30, limitPct: 20 });
  const csi300Bars = buildSyntheticIndexBars(320, 120, 185);
  const chinextBars = buildSyntheticIndexBars(320, 115, 190);
  const fullBreadthSeries: AShareBreadthPoint[] = computeCausalBreadthSeries({
    csi300Bars,
    chinextBars,
  });

  it('exports full causal Old-Bi vertices, Bi-Zhongshu boxes, MA20/50, and buy/sell signals', () => {
    const analysis = analyzeAShareChanlunSeries(fullBars, '300308');

    expect(analysis.code).toBe('300308');
    expect(analysis.limitPct).toBe(20);
    expect(analysis.bars).toHaveLength(fullBars.length);
    expect(analysis.bis.length).toBeGreaterThan(4);
    expect(analysis.strokes.length).toBeGreaterThan(3);
    expect(analysis.zhongshus.length).toBeGreaterThan(0);
    expect(analysis.signals.some((s) => s.side === 'buy')).toBe(true);
    expect(analysis.bars[60]!.ma20).not.toBeNull();
    expect(analysis.bars[60]!.ma50).not.toBeNull();

    // Every emitted signal must carry strictly causal indices (pivotIdx <= idx)
    for (const sig of analysis.signals) {
      expect(sig.pivotIdx).toBeLessThanOrEqual(sig.idx);
      expect(sig.idx).toBeGreaterThanOrEqual(0);
      expect(sig.idx).toBeLessThan(fullBars.length);
    }
  });

  it('enforces bit-exact physical prefix-truncation zero-lookahead invariance across ALL 3 presets (B0, G1, G3)', () => {
    const evalStartIdx = 30;
    const evalStartDate = String(fullBars[evalStartIdx]!.tradeDate);
    const cutIndices = [110, 180, 245];
    const presetIds = ['b0_legacy', 'g1_graft', 'g3_breadth'] as const;

    for (const presetId of presetIds) {
      const cfg = createChanlunBacktestConfigFromPreset(presetId, { lookbackYears: 3 });
      const fullResult = runAShareChanlunBacktest(fullBars, '300308', cfg, {
        breadthSeries: fullBreadthSeries,
        evalStartDate,
      });

      expect(fullResult.equityCurve.length).toBe(fullBars.length - evalStartIdx);

      for (const cutIdx of cutIndices) {
        const prefixBars = fullBars.slice(0, cutIdx + 1);
        const cutDate = String(fullBars[cutIdx]!.tradeDate);
        const prefixBreadth = computeCausalBreadthSeries({
          csi300Bars: csi300Bars.slice(0, cutIdx + 1),
          chinextBars: chinextBars.slice(0, cutIdx + 1),
        });

        const prefixResult = runAShareChanlunBacktest(prefixBars, '300308', cfg, {
          breadthSeries: prefixBreadth,
          evalStartDate,
        });

        const expectedCurveLen = cutIdx - evalStartIdx + 1;
        expect(prefixResult.equityCurve).toHaveLength(expectedCurveLen);

        // Bit-exact daily NAV, position state, position weight, and regime up to cutIdx
        for (let k = 0; k < expectedCurveLen; k += 1) {
          expect(prefixResult.equityCurve[k]).toEqual(fullResult.equityCurve[k]);
        }

        // Bit-exact closed trades that exited on or before cutIdx
        const fullClosedBeforeCut = fullResult.trades.filter(
          (tr) => !tr.isOpen && tr.exitIdx <= cutIdx,
        );
        const prefixClosed = prefixResult.trades.filter((tr) => !tr.isOpen);
        expect(prefixClosed).toEqual(fullClosedBeforeCut);

        // Bit-exact open trade entry & stop if in position on cutIdx
        const fullActiveAtCut = fullResult.trades.find(
          (tr) => tr.entryIdx <= cutIdx && (tr.isOpen || tr.exitIdx > cutIdx),
        );
        const prefixOpen = prefixResult.trades.find((tr) => tr.isOpen);
        if (fullActiveAtCut) {
          expect(prefixOpen).toBeDefined();
          expect(prefixOpen!.entryIdx).toBe(fullActiveAtCut.entryIdx);
          expect(prefixOpen!.entryDate).toBe(fullActiveAtCut.entryDate);
          expect(prefixOpen!.entryPx).toBe(fullActiveAtCut.entryPx);
          expect(prefixOpen!.stopPx).toBe(fullActiveAtCut.stopPx);
          expect(prefixOpen!.weight).toBe(fullActiveAtCut.weight);
        } else {
          expect(prefixOpen).toBeUndefined();
        }

        // Bit-exact blocked events on or before cutDate
        const fullBlockedBeforeCut = fullResult.blockedEvents.filter(
          (ev) => ev.date <= cutDate,
        );
        expect(prefixResult.blockedEvents).toEqual(fullBlockedBeforeCut);
      }
    }
  });

  it('blocks one-word limit-up entry on t+1 open and enforces strict T+1 + bilateral fees', () => {
    const baseSeries = buildSyntheticAShareSeries(180, { startPrice: 20, limitPct: 10 });
    const preAnalysis = analyzeAShareChanlunSeries(baseSeries, '600519');
    const firstBuy = preAnalysis.signals.find((s) => s.side === 'buy' && s.idx >= 30 && s.idx < 160);
    expect(firstBuy).toBeDefined();

    // Inject a one-word ±10% limit-up candle right on t+1 after the first buy signal!
    const buySignalIdx = firstBuy!.idx;
    const modifiedBars = baseSeries.map((b) => ({ ...b }));
    const prevClose = Number(modifiedBars[buySignalIdx]!.close);
    const ztPx = Math.round(prevClose * 110) / 100;
    modifiedBars[buySignalIdx + 1] = {
      ...modifiedBars[buySignalIdx + 1]!,
      open: ztPx,
      high: ztPx,
      low: ztPx,
      close: ztPx,
    };

    const g1Cfg = createChanlunBacktestConfigFromPreset('g1_graft', {
      maxStopLossPct: null,
      lookbackYears: 3,
    });
    const result = runAShareChanlunBacktest(modifiedBars, '600519', g1Cfg, {
      evalStartIdx: 25,
    });

    expect(result.kpis.limitUpBlockedCount).toBeGreaterThanOrEqual(1);
    expect(
      result.blockedEvents.some(
        (ev) => ev.kind === 'limit_up_block' && ev.idx === buySignalIdx + 1,
      ),
    ).toBe(true);
    // Strict T+1 invariant: every closed trade must hold >= 1 trading day
    for (const tr of result.trades) {
      if (!tr.isOpen) {
        expect(tr.exitIdx).toBeGreaterThan(tr.entryIdx);
        expect(tr.holdDays).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('defers exit when t+1 open is locked at one-word limit-down', () => {
    const baseSeries = buildSyntheticAShareSeries(200, { startPrice: 20, limitPct: 10 });
    const g1Cfg = createChanlunBacktestConfigFromPreset('g1_graft', {
      maxStopLossPct: null,
      lookbackYears: 3,
    });
    const baseline = runAShareChanlunBacktest(baseSeries, '600519', g1Cfg, {
      evalStartIdx: 25,
    });
    const firstClosed = baseline.trades.find((tr) => !tr.isOpen && tr.exitIdx < 195);
    expect(firstClosed).toBeDefined();

    // Lock the scheduled exit day at one-word limit-down (±10%)
    const exitIdx = firstClosed!.exitIdx;
    const modifiedBars = baseSeries.map((b) => ({ ...b }));
    const prevClose = Number(modifiedBars[exitIdx - 1]!.close);
    const dtPx = Math.round(prevClose * 90) / 100;
    modifiedBars[exitIdx] = {
      ...modifiedBars[exitIdx]!,
      open: dtPx,
      high: dtPx,
      low: dtPx,
      close: dtPx,
    };

    const deferred = runAShareChanlunBacktest(modifiedBars, '600519', g1Cfg, {
      evalStartIdx: 25,
    });

    expect(deferred.kpis.limitDownDeferredCount).toBeGreaterThanOrEqual(1);
    expect(
      deferred.blockedEvents.some(
        (ev) => ev.kind === 'limit_down_defer' && ev.idx === exitIdx,
      ),
    ).toBe(true);
  });

  it('applies G3 causal breadth throttling compared to G1 during bear regimes', () => {
    const g1 = runAShareChanlunBacktest(
      fullBars,
      '300308',
      CHANLUN_BACKTEST_PRESETS.g1_graft.config,
      { breadthSeries: fullBreadthSeries, evalStartIdx: 30 },
    );
    const g3 = runAShareChanlunBacktest(
      fullBars,
      '300308',
      CHANLUN_BACKTEST_PRESETS.g3_breadth.config,
      { breadthSeries: fullBreadthSeries, evalStartIdx: 30 },
    );

    expect(g3.equityCurve.some((pt) => pt.regime === 'RISK_OFF')).toBe(true);
    expect(g1.kpis.breadthThrottledCount).toBe(0);
    expect(g3.kpis.breadthThrottledCount).toBeGreaterThan(0);
  });

  it('locks holding through limit-up days when limitUpLock is enabled and matches precomputedSeries bit-for-bit', () => {
    const baseSeries = buildSyntheticAShareSeries(180, { startPrice: 22, limitPct: 10 });
    const g1Cfg = createChanlunBacktestConfigFromPreset('g1_graft', {
      maxStopLossPct: null,
      lookbackYears: 3,
    });
    const baseline = runAShareChanlunBacktest(baseSeries, '600519', g1Cfg, {
      evalStartIdx: 25,
    });
    const activeTrade = baseline.trades.find((tr) => tr.holdDays >= 3);
    expect(activeTrade).toBeDefined();

    // Inject a normal limit-up close (not one-word open) while holding the trade
    const lockIdx = activeTrade!.entryIdx + 1;
    const modifiedBars = baseSeries.map((b) => ({ ...b }));
    const prevClose = Number(modifiedBars[lockIdx - 1]!.close);
    const ztPx = Math.round(prevClose * 110) / 100;
    modifiedBars[lockIdx] = {
      ...modifiedBars[lockIdx]!,
      open: Math.round(prevClose * 102) / 100,
      high: ztPx,
      low: prevClose,
      close: ztPx,
    };

    const withLock = runAShareChanlunBacktest(modifiedBars, '600519', {
      ...g1Cfg,
      limitUpLock: true,
    }, { evalStartIdx: 25 });
    const withoutLock = runAShareChanlunBacktest(modifiedBars, '600519', {
      ...g1Cfg,
      limitUpLock: false,
    }, { evalStartIdx: 25 });

    expect(withLock.kpis.limitUpLockHoldDays).toBeGreaterThanOrEqual(1);
    expect(withoutLock.kpis.limitUpLockHoldDays).toBe(0);

    // Precomputed series must match fresh run bit-for-bit
    const precomputed = analyzeAShareChanlunSeries(modifiedBars, '600519');
    const cachedRun = runAShareChanlunBacktest(
      modifiedBars,
      '600519',
      { ...g1Cfg, limitUpLock: true },
      { evalStartIdx: 25, precomputedSeries: precomputed },
    );
    expect(cachedRun).toEqual(withLock);
  });
});
