import {
  analyzeAShareChanlunSeries,
  type AShareChanlunSeriesAnalysis,
  type AShareChanlunSignal,
  type ChanlunBarInput,
} from '@/lib/chanlun/engine';
import {
  CHANLUN_BACKTEST_PRESETS,
  DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG,
  computeCausalBreadthSeries,
  createChanlunBacktestConfigFromPreset,
  evaluateAShareV3Regime,
  evaluateV3SentimentFromDragonSnapshot,
  runAShareChanlunBacktest,
  type AShareBreadthPoint,
  type AShareCrossSectionalBreadthInput,
} from '@/lib/chanlun/backtest';
import { buildDemoChanlunKline } from '@/lib/chanlun/demo-kline';

function makeTradingDate(idx: number, startYear = 2024, startMonth = 0, startDay = 2): string {
  const base = new Date(Date.UTC(startYear, startMonth, startDay));
  base.setUTCDate(base.getUTCDate() + Math.floor((idx * 7) / 5));
  return base.toISOString().slice(0, 10);
}

function buildRichSeries(
  count: number,
  options: { startPrice?: number; limitPct?: number; baseVol?: number } = {},
): ChanlunBarInput[] {
  const startPrice = options.startPrice ?? 30;
  const limitPct = options.limitPct ?? 10;
  const baseVol = options.baseVol ?? 1_500_000;
  const bars: ChanlunBarInput[] = [];
  let prev = startPrice;

  for (let i = 0; i < count; i += 1) {
    const tradeDate = makeTradingDate(i);
    const phase = i % 94;
    let drift = 0;
    if (phase < 16) drift = -0.015;
    else if (phase < 34) drift = 0.022;
    else if (phase < 48) drift = -0.011;
    else if (phase < 66) drift = 0.024;
    else if (phase < 78) drift = -0.01;
    else drift = 0.016;

    const wave = Math.sin(i * 0.48) * 0.014;
    const isGene = i > 15 && (phase === 24 || phase === 56);
    const rawRet = isGene
      ? (limitPct / 100) * 0.85
      : Math.max(-(limitPct / 100) * 0.84, Math.min((limitPct / 100) * 0.84, drift + wave));

    const preCloseEx = Math.round(prev * 100) / 100;
    const open = Math.max(2, Math.round(preCloseEx * (1 + rawRet * 0.25) * 100) / 100);
    const close = Math.max(2, Math.round(preCloseEx * (1 + rawRet) * 100) / 100);
    const high =
      Math.round(Math.min(preCloseEx * (1 + limitPct / 100), Math.max(open, close) * 1.015) * 100) /
      100;
    const low = Math.max(1.5, Math.round(Math.min(open, close) * 0.985 * 100) / 100);
    const volume = Math.round(baseVol * (isGene ? 1.9 : close > open ? 1.35 : 0.78));
    const turnoverRate = Math.round((3.4 + (isGene ? 2.5 : Math.abs(Math.sin(i * 0.3)) * 1.6)) * 100) / 100;

    bars.push({
      tradeDate,
      open,
      high,
      low,
      close,
      volume,
      turnoverRate,
      amount: 3.8e8,
      rawOpen: open,
      rawHigh: high,
      rawLow: low,
      rawClose: close,
      preCloseEx,
    });
    prev = close;
  }
  return bars;
}

function buildIndexBars(
  count: number,
  regimes: Array<{ start: number; end: number; ret: number }>,
): ChanlunBarInput[] {
  const bars: ChanlunBarInput[] = [];
  let px = 3800;
  for (let i = 0; i < count; i += 1) {
    const tradeDate = makeTradingDate(i);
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
    side: sig.side ?? 'buy',
    label: sig.label,
    price: sig.price ?? bar.low,
    closePx: bar.close,
    pivotStopPx: sig.pivotStopPx ?? Math.round(bar.close * 0.92 * 100) / 100,
    structuralStopPx: sig.structuralStopPx ?? Math.round(bar.close * 0.92 * 100) / 100,
    trendDefensePx: sig.trendDefensePx ?? state.trendDefensePx,
    stopWidthPct: sig.stopWidthPct ?? 8,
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

function makeBreadthPoint(overrides: Partial<AShareBreadthPoint> = {}): AShareBreadthPoint {
  return {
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
    dBreadth3: 0.04,
    dBreadth5: 0.06,
    limitUpCount: 70,
    limitDownCount: 2,
    explodedCount: 18,
    explodedRate: 0.2,
    blastRate1d: 0.2,
    blastRate3d: 0.22,
    yestLuPrem1d: 0.024,
    yestLuPrem3d: 0.021,
    maxHeight: 6,
    isIceRecovery: false,
    isProxyBreadth: false,
    isProxySentiment: false,
    ...overrides,
  };
}

describe('A-Share Chanlun V3 (5-State Sentiment Cycle + Dynamic Budget + Volume-Dry Zombie Stop)', () => {
  it('sets v3_ashare as default preset with exact locked V3_Balanced_AC parameters while preserving all 5 presets', () => {
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.preset).toBe('v3_ashare');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.sentimentGateMode).toBe('v3_5state');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.regimeGateMode).toBe('v3_5state');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.zombieExitEnabled).toBe(true);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.zombieMinHoldDays).toBe(7);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.zombieMaxRetPct).toBe(2.0);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.zombieMaxVolRatio).toBe(0.85);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.recommendedMaxSlots).toBe(8);
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.exitMode).toBe('ashare_swing_v2');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.stopLossMode).toBe('board_adaptive');
    expect(DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG.useHistoricalStampDuty).toBe(true);

    // All 5 presets intact and distinct
    expect(Object.keys(CHANLUN_BACKTEST_PRESETS).sort()).toEqual([
      'b0_legacy',
      'g1_graft',
      'g3_breadth',
      'v2_ashare',
      'v3_ashare',
    ]);
    expect(CHANLUN_BACKTEST_PRESETS.v2_ashare.config.sentimentGateMode).toBe('v2_dual_breadth');
    expect(CHANLUN_BACKTEST_PRESETS.v2_ashare.config.zombieExitEnabled).toBe(false);
    expect(CHANLUN_BACKTEST_PRESETS.g3_breadth.config.sentimentGateMode).toBe('g3_legacy');
    expect(CHANLUN_BACKTEST_PRESETS.g1_graft.config.sentimentGateMode).toBe('none');
    expect(CHANLUN_BACKTEST_PRESETS.b0_legacy.config.exitMode).toBe('chanlun_sell');
  });

  it('classifies all 5 A-share sentiment states bit-exact with 8-slot budget mapping and graceful null fallback', () => {
    // 1. MAIN_UP (bothBull + healthy breadth -> 100% budget, 8/8 slots)
    const mainUp = evaluateAShareV3Regime(makeBreadthPoint(), '10cm');
    expect(mainUp.state).toBe('MAIN_UP');
    expect(mainUp.stateCn).toBe('主升');
    expect(mainUp.budget).toBe(1.0);
    expect(mainUp.regimeBudgetPct).toBe(100);
    expect(mainUp.recommendedSlots).toBe(8);
    expect(mainUp.allow10).toBe(true);
    expect(mainUp.allow20).toBe(true);
    expect(mainUp.allowIceB1).toBe(false);

    // 1b. MAIN_UP via strongRelayMain (only 10cm bull, 20cm above MA20, br >= 0.50, prem3 >= 1.8%, blast3 < 35%)
    const relayMain = evaluateAShareV3Regime(
      makeBreadthPoint({
        chinextAbove20: true,
        chinextAbove50: false,
        csi1000Above20: false,
        csi1000Above50: false,
        pctAboveMa20: 0.52,
        yestLuPrem3d: 0.022,
        blastRate3d: 0.28,
      }),
      '20cm',
    );
    expect(relayMain.state).toBe('MAIN_UP');
    expect(relayMain.allow20).toBe(true);
    expect(relayMain.regimeBudgetPct).toBe(100);

    // 2a. LAUNCH strong (single board bull, dBreadth5 >= 0.02, prem3 >= 0.008, blast3 < 0.38 -> 90%, 7/8 slots)
    const launchStrong = evaluateAShareV3Regime(
      makeBreadthPoint({
        chinextAbove20: false,
        chinextAbove50: false,
        csi1000Above20: false,
        csi1000Above50: false,
        pctAboveMa20: 0.48,
        dBreadth5: 0.035,
        yestLuPrem3d: 0.011,
        blastRate3d: 0.3,
      }),
      '10cm',
    );
    expect(launchStrong.state).toBe('LAUNCH');
    expect(launchStrong.stateCn).toBe('启动');
    expect(launchStrong.budget).toBe(0.9);
    expect(launchStrong.regimeBudgetPct).toBe(90);
    expect(launchStrong.recommendedSlots).toBe(7);
    expect(launchStrong.allow10).toBe(true);
    expect(launchStrong.allow20).toBe(false);

    // 2b. LAUNCH normal (single board bull, moderate slope/prem -> 72%, 5/8 slots)
    const launchNorm = evaluateAShareV3Regime(
      makeBreadthPoint({
        chinextAbove20: false,
        chinextAbove50: false,
        csi1000Above20: false,
        csi1000Above50: false,
        pctAboveMa20: 0.44,
        dBreadth5: 0.005,
        yestLuPrem3d: 0.004,
        blastRate3d: 0.32,
      }),
      '10cm',
    );
    expect(launchNorm.state).toBe('LAUNCH');
    expect(launchNorm.budget).toBe(0.72);
    expect(launchNorm.regimeBudgetPct).toBe(72);
    expect(launchNorm.recommendedSlots).toBe(5);

    // 3. ICE_REBOUND (pctAboveMa20 < 0.20 OR isIceRecovery && br < 0.32 -> 80%, 5/8 slots, 1/1p only)
    const ice = evaluateAShareV3Regime(
      makeBreadthPoint({
        csi300Above20: false,
        csi300Above50: false,
        chinextAbove20: false,
        chinextAbove50: false,
        csi1000Above20: false,
        csi1000Above50: false,
        pctAboveMa20: 0.16,
      }),
      '20cm',
    );
    expect(ice.state).toBe('ICE_REBOUND');
    expect(ice.stateCn).toBe('冰点修复');
    expect(ice.budget).toBe(0.8);
    expect(ice.regimeBudgetPct).toBe(80);
    expect(ice.recommendedSlots).toBe(5);
    expect(ice.allowIceB1).toBe(true);
    expect(ice.allow10).toBe(false);
    expect(ice.allow20).toBe(false);
    expect(ice.bearFreeze).toBe(true);

    // 4. HIGH_DIVERGENCE (br >= 0.58 && blast3 >= 0.45 && prem3 < 0.010 -> 50%, 4/8 slots, highDiv = true)
    const highDiv = evaluateAShareV3Regime(
      makeBreadthPoint({
        pctAboveMa20: 0.64,
        blastRate3d: 0.49,
        yestLuPrem3d: 0.004,
      }),
      '10cm',
    );
    expect(highDiv.state).toBe('HIGH_DIVERGENCE');
    expect(highDiv.stateCn).toBe('高位分歧');
    expect(highDiv.budget).toBe(0.5);
    expect(highDiv.regimeBudgetPct).toBe(50);
    expect(highDiv.recommendedSlots).toBe(4);
    expect(highDiv.highDiv).toBe(true);

    // 5a. FREEZE_EBB via negative relay premium & falling breadth (prem3 < -0.002 && dBr5 < 0 -> 0%, 0/8 slots)
    const freezeNegPrem = evaluateAShareV3Regime(
      makeBreadthPoint({
        pctAboveMa20: 0.45,
        dBreadth5: -0.08,
        yestLuPrem3d: -0.015,
      }),
      '10cm',
    );
    expect(freezeNegPrem.state).toBe('FREEZE_EBB');
    expect(freezeNegPrem.stateCn).toBe('退潮冰封');
    expect(freezeNegPrem.budget).toBe(0);
    expect(freezeNegPrem.regimeBudgetPct).toBe(0);
    expect(freezeNegPrem.recommendedSlots).toBe(0);
    expect(freezeNegPrem.allow10).toBe(false);
    expect(freezeNegPrem.allow20).toBe(false);
    expect(freezeNegPrem.allowIceB1).toBe(false);

    // 5b. FREEZE_EBB via limit-down panic (ld >= 5 && ld > lu) + bearFreeze panic flag
    const freezePanic = evaluateAShareV3Regime(
      makeBreadthPoint({
        pctAboveMa20: 0.35,
        limitUpCount: 3,
        limitDownCount: 12,
      }),
      '20cm',
    );
    expect(freezePanic.state).toBe('FREEZE_EBB');
    expect(freezePanic.budget).toBe(0);
    expect(freezePanic.bearFreeze).toBe(true);

    // 6. Graceful null fallback (no NaN, safe defaults)
    const fallback = evaluateAShareV3Regime(null, '20cm');
    expect(fallback.state).toBe('MAIN_UP');
    expect(fallback.isProxyTelemetry).toBe(true);
    expect(Number.isFinite(fallback.dBreadth5)).toBe(true);
    expect(Number.isFinite(fallback.blastRate3d)).toBe(true);
    expect(Number.isFinite(fallback.yestLuPrem3d)).toBe(true);
  });

  it('enforces FREEZE_EBB 0% entry veto and HIGH_DIVERGENCE TightGene>=4.0 filter in backtest', () => {
    const bars = buildRichSeries(95, { startPrice: 20, limitPct: 10 });
    const baseSeries = injectSyntheticSignal(
      analyzeAShareChanlunSeries(bars, '601138'),
      72,
      { kind: 'donchian_20d', label: '20D放量突破', pivotStopPx: Number(bars[72]!.close) * 0.93 },
    );

    // FREEZE_EBB on every date -> strictly blocks entry
    const freezeBreadth = bars.map((b) =>
      makeBreadthPoint({
        date: String(b.tradeDate),
        pctAboveMa20: 0.36,
        dBreadth5: -0.12,
        yestLuPrem3d: -0.025,
        limitUpCount: 4,
        limitDownCount: 10,
      }),
    );
    const freezeRes = runAShareChanlunBacktest(
      bars,
      '601138',
      createChanlunBacktestConfigFromPreset('v3_ashare', {
        enableGeneFilter: false,
        enableClimaxGuard: false,
      }),
      { evalStartIdx: 70, precomputedSeries: baseSeries, breadthSeries: freezeBreadth },
    );
    expect(freezeRes.trades).toHaveLength(0);
    expect(freezeRes.kpis.breadthThrottledCount).toBeGreaterThanOrEqual(1);
    expect(freezeRes.blockedEvents.some((ev) => ev.detail.includes('FREEZE_EBB'))).toBe(true);

    // HIGH_DIVERGENCE with weak TightGene score (< 4.0) -> blocked; with strong score -> enters at 50%
    const highDivBreadth = bars.map((b) =>
      makeBreadthPoint({
        date: String(b.tradeDate),
        pctAboveMa20: 0.62,
        blastRate3d: 0.48,
        yestLuPrem3d: 0.005,
      }),
    );
    // Zero out luCount20/strongGeneCount20/avgAmt20 at idx 72 so TightGene score < 4.0
    const weakSeries: AShareChanlunSeriesAnalysis = {
      ...baseSeries,
      dailyStates: baseSeries.dailyStates.map((st, idx) =>
        idx === 72
          ? {
              ...st,
              luCount20: 0,
              strongGeneCount20: 0,
              lastGeneMid: null,
              pullbackVolToGene: null,
              rs60: -0.1,
              avgAmt20: 9e8,
              ma20: Math.min(st.close * 0.98, st.ma20 ?? st.close * 0.98),
            }
          : st,
      ),
    };
    const highDivWeakRes = runAShareChanlunBacktest(
      bars,
      '601138',
      createChanlunBacktestConfigFromPreset('v3_ashare', {
        enableGeneFilter: false,
        enableClimaxGuard: false,
      }),
      { evalStartIdx: 70, precomputedSeries: weakSeries, breadthSeries: highDivBreadth },
    );
    expect(highDivWeakRes.trades.some((tr) => tr.entryIdx === 73)).toBe(false);
    expect(
      highDivWeakRes.blockedEvents.some((ev) => ev.detail.includes('HIGH_DIVERGENCE')),
    ).toBe(true);

    // Now ensure strong TightGene (>= 4.0) at idx 72 -> passes at 50% weight
    const strongSeries: AShareChanlunSeriesAnalysis = {
      ...baseSeries,
      dailyStates: baseSeries.dailyStates.map((st, idx) =>
        idx === 72
          ? {
              ...st,
              luCount20: 2,
              strongGeneCount20: 2,
              lastGeneMid: st.close * 0.95,
              holdsGeneMid: true,
              pullbackVolToGene: 0.55,
              rs60: 0.18,
              avgAmt20: 3e8,
              ma20: Math.min(st.close * 0.98, st.ma20 ?? st.close * 0.98),
            }
          : st,
      ),
    };
    const highDivStrongRes = runAShareChanlunBacktest(
      bars,
      '601138',
      createChanlunBacktestConfigFromPreset('v3_ashare', {
        enableGeneFilter: false,
        enableClimaxGuard: false,
      }),
      { evalStartIdx: 70, precomputedSeries: strongSeries, breadthSeries: highDivBreadth },
    );
    const strongEntry = highDivStrongRes.trades.find((tr) => tr.entryIdx === 73);
    expect(strongEntry).toBeDefined();
    expect(strongEntry!.weight).toBe(0.5);
    expect(strongEntry!.entrySentimentState).toBe('HIGH_DIVERGENCE');
  });

  it('triggers Pillar 3 Volume-Dry Zombie Time-Stop strictly after hold>=7d, ret<2%, close<MA10, volR<0.85, respects T+1 & locked limit-down deferral, and stays off in V2', () => {
    // Build a flat liquid series with steady volume 1,000,000
    const bars: ChanlunBarInput[] = [];
    for (let i = 0; i < 110; i += 1) {
      const close = i === 70 ? 20.0 : i >= 71 && i <= 76 ? 20.3 : i >= 77 ? 19.85 : 20.0;
      const open = close;
      const high = Math.round(close * 1.01 * 100) / 100;
      const low = Math.round(close * 0.99 * 100) / 100;
      // On bar 78 (holdDays = 78 - 71 = 7!), volume dries up to 600,000 -> volRatio20 ~ 0.60 < 0.85!
      // On bar 77 (holdDays = 6), volume is ALSO dry (600,000), proving holdDays < 7 does NOT trigger!
      const volume = i === 77 || i === 78 ? 600_000 : 1_000_000;
      bars.push({
        tradeDate: makeTradingDate(i),
        open,
        high,
        low,
        close,
        volume,
        turnoverRate: 3.0,
        amount: 3.5e8,
        rawOpen: open,
        rawHigh: high,
        rawLow: low,
        rawClose: close,
        preCloseEx: i > 0 ? Number(bars[i - 1]!.rawClose) : open,
      });
    }

    // Signal at idx 70 -> enters at idx 71 open (20.30).
    // By idx 78: holdDays = 7, close = 19.85 < MA10 (~20.15), ret = (19.85/20.30 - 1) = -2.2% < +2%, volRatio20 < 0.85!
    const series = injectSyntheticSignal(
      analyzeAShareChanlunSeries(bars, '601138'),
      70,
      { kind: 'donchian_20d', label: '20D放量突破', pivotStopPx: 17.8 },
    );
    expect(series.dailyStates[78]!.volRatio20).toBeLessThan(0.85);
    expect(series.dailyStates[78]!.close).toBeLessThan(series.dailyStates[78]!.ma10!);

    const v3Cfg = createChanlunBacktestConfigFromPreset('v3_ashare', {
      enableBreadthGate: false,
      enableGeneFilter: false,
      enableClimaxGuard: false,
    });
    const v3Res = runAShareChanlunBacktest(bars, '601138', v3Cfg, {
      evalStartIdx: 69,
      precomputedSeries: series,
    });

    // Queued at idx 78 close -> executed at idx 79 open (T+1 strictly enforced!)
    expect(v3Res.kpis.zombieExitCount).toBe(1);
    const zTrade = v3Res.trades.find((tr) => tr.entryIdx === 71);
    expect(zTrade).toBeDefined();
    expect(zTrade!.exitIdx).toBe(79);
    expect(zTrade!.holdDays).toBe(8);
    expect(zTrade!.exitReason).toBe('缩量僵尸止损');
    expect(zTrade!.exitTag).toBe('ZOMBIE_DRY');

    // Control 1: V2 preset has zombieExitEnabled = false -> does NOT exit at idx 79
    const v2Cfg = createChanlunBacktestConfigFromPreset('v2_ashare', {
      enableBreadthGate: false,
      enableGeneFilter: false,
      enableClimaxGuard: false,
    });
    const v2Res = runAShareChanlunBacktest(bars, '601138', v2Cfg, {
      evalStartIdx: 69,
      precomputedSeries: series,
    });
    expect(v2Res.kpis.zombieExitCount).toBe(0);
    const v2Trade = v2Res.trades.find((tr) => tr.entryIdx === 71);
    expect(v2Trade?.exitIdx).not.toBe(79);

    // Control 2: If volume at idx 78 is high (1,100,000 => volRatio20 > 0.85), zombie exit MUST NOT fire at idx 79!
    const highVolBars = bars.map((b, i) => (i === 78 ? { ...b, volume: 1_100_000 } : b));
    const highVolSeries = injectSyntheticSignal(
      analyzeAShareChanlunSeries(highVolBars, '601138'),
      70,
      { kind: 'donchian_20d', label: '20D放量突破', pivotStopPx: 17.8 },
    );
    const highVolRes = runAShareChanlunBacktest(highVolBars, '601138', v3Cfg, {
      evalStartIdx: 69,
      precomputedSeries: highVolSeries,
    });
    expect(highVolRes.kpis.zombieExitCount).toBe(0);

    // Control 3: Locked limit-down on idx 79 MUST defer zombie exit to idx 80 and preserve ZOMBIE_DRY tag!
    const lldBars = bars.map((b) => ({ ...b }));
    const dtPx = Math.round(Number(lldBars[78]!.rawClose) * 90) / 100;
    lldBars[79] = {
      ...lldBars[79]!,
      open: dtPx,
      high: dtPx,
      low: dtPx,
      close: dtPx,
      rawOpen: dtPx,
      rawHigh: dtPx,
      rawLow: dtPx,
      rawClose: dtPx,
      preCloseEx: Number(lldBars[78]!.rawClose),
    };
    const lldSeries = injectSyntheticSignal(
      analyzeAShareChanlunSeries(lldBars, '601138'),
      70,
      { kind: 'donchian_20d', label: '20D放量突破', pivotStopPx: 17.8 },
    );
    const lldRes = runAShareChanlunBacktest(lldBars, '601138', v3Cfg, {
      evalStartIdx: 69,
      precomputedSeries: lldSeries,
    });
    const deferredZ = lldRes.trades.find((tr) => tr.entryIdx === 71);
    expect(deferredZ).toBeDefined();
    expect(deferredZ!.exitIdx).toBe(80);
    expect(deferredZ!.deferredExitDays).toBe(1);
    expect(deferredZ!.exitTag).toBe('ZOMBIE_DRY');
    expect(lldRes.kpis.zombieExitCount).toBe(1);
    expect(lldRes.kpis.limitDownDeferredCount).toBeGreaterThanOrEqual(1);

    // Control 4: 1/1p bottom-divergence rebound positions are EXEMPT from zombie exit
    const b1Series = injectSyntheticSignal(
      analyzeAShareChanlunSeries(bars, '601138'),
      70,
      { kind: '1', label: '一买', pivotStopPx: 17.8 },
    );
    const b1Res = runAShareChanlunBacktest(bars, '601138', v3Cfg, {
      evalStartIdx: 69,
      precomputedSeries: b1Series,
    });
    expect(b1Res.kpis.zombieExitCount).toBe(0);
    const b1Trade = b1Res.trades.find((tr) => tr.entryIdx === 71);
    expect(b1Trade?.exitTag).toBeUndefined();
  });

  it('passes bit-exact physical prefix-truncation 0-drift audit for v3_ashare with BOTH real cross-sectional telemetry and index-proxy telemetry', () => {
    const count = 280;
    const bars20 = buildRichSeries(count, { startPrice: 36, limitPct: 20 });
    const bars10 = buildRichSeries(count, { startPrice: 22, limitPct: 10 });
    const csi300 = buildIndexBars(count, [{ start: 105, end: 155, ret: -0.009 }]);
    const chinext = buildIndexBars(count, [{ start: 100, end: 160, ret: -0.011 }]);
    const csi1000 = buildIndexBars(count, [{ start: 102, end: 158, ret: -0.01 }]);

    // Build realistic multi-regime cross-sectional telemetry across all 5 states
    const csFull: AShareCrossSectionalBreadthInput[] = bars20.map((b, i) => {
      const pctAboveMa20 =
        i >= 120 && i <= 132
          ? 0.16
          : i >= 133 && i <= 155
            ? 0.34
            : i >= 190 && i <= 205
              ? 0.64
              : 0.56 + Math.sin(i * 0.17) * 0.1;
      const blastRate = i >= 190 && i <= 205 ? 0.5 : 0.24;
      const lu = i >= 133 && i <= 155 ? 8 : 55;
      const ld = i >= 133 && i <= 155 ? 16 : 3;
      const prem1d =
        i >= 133 && i <= 155
          ? -0.018
          : i >= 190 && i <= 205
            ? 0.004
            : 0.02 + Math.cos(i * 0.13) * 0.008;
      return {
        date: String(b.tradeDate),
        pctAboveMa20,
        limitUpCount: lu,
        limitDownCount: ld,
        explodedCount: Math.round((lu * blastRate) / (1 - blastRate)),
        explodedRate: blastRate,
        yestLuN: Math.max(5, lu),
        yestLuPrem1d: prem1d,
        maxHeight: lu > 20 ? 5 : 1,
      };
    });

    const cutIndices = [110, 150, 200, 245];
    const evalStartIdx = 65;

    for (const [code, fullBars, withCs] of [
      ['300308', bars20, true] as const,
      ['601138', bars10, false] as const,
    ]) {
      const fullBreadth = computeCausalBreadthSeries({
        csi300Bars: csi300,
        chinextBars: chinext,
        csi1000Bars: csi1000,
        ...(withCs ? { crossSectionalBreadth: csFull } : {}),
      });
      const cfg = createChanlunBacktestConfigFromPreset('v3_ashare', { lookbackYears: 3 });
      const fullRes = runAShareChanlunBacktest(fullBars, code, cfg, {
        breadthSeries: fullBreadth,
        evalStartIdx,
      });

      for (const cutIdx of cutIndices) {
        const prefixBars = fullBars.slice(0, cutIdx + 1);
        const cutDate = String(fullBars[cutIdx]!.tradeDate);
        const prefixBreadth = computeCausalBreadthSeries({
          csi300Bars: csi300.slice(0, cutIdx + 1),
          chinextBars: chinext.slice(0, cutIdx + 1),
          csi1000Bars: csi1000.slice(0, cutIdx + 1),
          ...(withCs ? { crossSectionalBreadth: csFull.slice(0, cutIdx + 1) } : {}),
        });

        // Verify causal breadth & V3 5-state telemetry bit-exact equality up to cutIdx!
        const fullBreadthUpToCut = fullBreadth.filter((pt) => pt.date <= cutDate);
        expect(prefixBreadth).toEqual(fullBreadthUpToCut);

        const prefixRes = runAShareChanlunBacktest(prefixBars, code, cfg, {
          breadthSeries: prefixBreadth,
          evalStartIdx,
        });

        const expectedLen = cutIdx - evalStartIdx + 1;
        expect(prefixRes.equityCurve).toHaveLength(expectedLen);
        for (let k = 0; k < expectedLen; k += 1) {
          expect(prefixRes.equityCurve[k]).toEqual(fullRes.equityCurve[k]);
        }

        const fullClosedBeforeCut = fullRes.trades.filter(
          (tr) => !tr.isOpen && tr.exitIdx <= cutIdx,
        );
        const prefixClosed = prefixRes.trades.filter((tr) => !tr.isOpen);
        expect(prefixClosed).toEqual(fullClosedBeforeCut);

        const fullBlockedBeforeCut = fullRes.blockedEvents.filter((ev) => ev.date <= cutDate);
        expect(prefixRes.blockedEvents).toEqual(fullBlockedBeforeCut);
      }
    }
  });

  it('populates V3 sentiment telemetry cleanly in demo-kline and Dragon-Head snapshot helper without NaN', () => {
    const demo = buildDemoChanlunKline('300308');
    expect(demo.sentimentTelemetry).toBeDefined();
    expect(demo.sentimentSeries && demo.sentimentSeries.length).toBeGreaterThan(200);
    expect(demo.liveBreadth?.yestLuPrem3d).toBeDefined();
    expect(Number.isFinite(demo.sentimentTelemetry!.yestLuPrem3d)).toBe(true);
    expect(Number.isFinite(demo.sentimentTelemetry!.blastRate3d)).toBe(true);
    expect(Number.isFinite(demo.sentimentTelemetry!.dBreadth5)).toBe(true);

    const fromSnap = evaluateV3SentimentFromDragonSnapshot({
      asOf: '2026-12-25',
      sentiment: {
        date: '2026-12-25',
        prevDate: '2026-12-24',
        source: 't1_frozen',
        sourceLabel: 'T-1',
        ztN: 10,
        zbN: 15,
        dtN: 22,
        lbN: 1,
        maxLb: 2,
        promo: 0.05,
        zbRate: 0.6,
        prem: -2.4,
        premSampleN: 18,
        temp: 25,
        phase: 'ebb',
        phaseCn: '退潮',
        phaseRange: '0–1成',
        phaseDesc: '退潮防守',
        adviceMaxPos: 0,
        components: {
          ztBreadthScore: 4,
          spaceHeightScore: 6,
          ladderScore: 2,
          premiumScore: 6,
          zbPenaltyScore: 24,
        },
        secRank: [],
      },
      marketBreadthThrottle: {
        regime: 'RISK_OFF',
        regimeCn: '防守',
        budgetMultiplier: 0.3,
        breadthScore: 28,
        reason: '退潮',
        qimenPolicyNote: '',
        pillars: {
          csi300Ok: false,
          smallGrowthOk: false,
          breadthOk: false,
          ma20BreadthPct: 37.3,
          pillarsPassed: 0,
          pillarsEvaluated: 3,
        },
      },
    });
    expect(fromSnap.state).toBe('FREEZE_EBB');
    expect(fromSnap.regimeBudgetPct).toBe(0);
    expect(fromSnap.recommendedSlots).toBe(0);
    expect(fromSnap.yestLuPrem1d).toBeCloseTo(-0.024, 4);
  });
});
