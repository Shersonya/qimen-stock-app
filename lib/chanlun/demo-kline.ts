import type { ChanlunKlineResponse } from '@/app/api/chanlun/kline/route';
import {
  computeCausalBreadthSeries,
  evaluateAShareV3Regime,
} from '@/lib/chanlun/backtest';
import { getAShareBoardTag, getAShareLimitPct } from '@/lib/chanlun/engine';
import { getSupportedMarketFromStockCode } from '@/lib/markets';

const DEMO_NAMES: Record<string, string> = {
  '300308': '中际旭创',
  '601138': '工业富联',
  '300059': '东方财富',
  '002594': '比亚迪',
  '600519': '贵州茅台',
  '601012': '隆基绿能',
};

function makeDate(idx: number): string {
  const base = new Date(Date.UTC(2024, 0, 2));
  base.setUTCDate(base.getUTCDate() + Math.floor((idx * 7) / 5));
  return base.toISOString().slice(0, 10);
}

export function buildDemoChanlunKline(rawCode = '300308'): ChanlunKlineResponse {
  const code = /^\d{6}$/.test(rawCode) ? rawCode : '300308';
  const market = getSupportedMarketFromStockCode(code) ?? 'CYB';
  const limitPct = getAShareLimitPct(code);
  const boardTag = getAShareBoardTag(code);
  const seed = Number(code.slice(-3)) || 308;
  const count = 340;

  const bars: ChanlunKlineResponse['bars'] = [];
  const csi300: ChanlunKlineResponse['benchmarks']['csi300'] = [];
  const chinext: ChanlunKlineResponse['benchmarks']['chinext'] = [];
  const csi1000: ChanlunKlineResponse['benchmarks']['csi300'] = [];

  let px = 45 + (seed % 65);
  let idx300 = 3600;
  let idxCy = 2050;
  let idx1000 = 5800;

  for (let i = 0; i < count; i += 1) {
    const tradeDate = makeDate(i);
    const phase = i % 92;
    let drift = 0;
    if (phase < 16) drift = -0.014;
    else if (phase < 34) drift = 0.022;
    else if (phase < 48) drift = -0.011;
    else if (phase < 68) drift = 0.024;
    else if (phase < 78) drift = -0.009;
    else drift = 0.015;

    const wave = Math.sin(i * 0.46 + (seed % 7)) * 0.015;
    const preCloseEx = Math.round(px * 100) / 100;
    const isGeneSurgeDay = i > 20 && (phase === 24 || phase === 56);

    let open: number;
    let close: number;
    let high: number;
    let low: number;
    if (isGeneSurgeDay) {
      const surgePct = (limitPct / 100) * 0.85;
      open = Math.max(5, Math.round(preCloseEx * 1.015 * 100) / 100);
      close = Math.max(5, Math.round(preCloseEx * (1 + surgePct) * 100) / 100);
      high = Math.round(Math.min(preCloseEx * (1 + limitPct / 100), close * 1.012) * 100) / 100;
      low = Math.max(4, Math.round(Math.min(open, preCloseEx) * 0.992 * 100) / 100);
    } else {
      const rawRet = Math.max(
        -(limitPct / 100) * 0.88,
        Math.min((limitPct / 100) * 0.88, drift + wave),
      );
      open = Math.max(5, Math.round(preCloseEx * (1 + rawRet * 0.25) * 100) / 100);
      close = Math.max(5, Math.round(preCloseEx * (1 + rawRet) * 100) / 100);
      high = Math.round(Math.max(open, close) * 1.018 * 100) / 100;
      low = Math.max(4, Math.round(Math.min(open, close) * 0.982 * 100) / 100);
    }

    const volume = Math.round(
      1_200_000 *
        (isGeneSurgeDay ? 1.85 : close > open ? 1.45 : 0.72) *
        (1 + 0.35 * Math.abs(Math.sin(i * 0.29))),
    );
    const amount = Math.round(Math.max(2.6e8, volume * 100 * close));
    const turnoverRate = Math.round((2.4 + (isGeneSurgeDay ? 3.2 : Math.abs(Math.sin(i * 0.37)) * 2.8)) * 100) / 100;

    bars.push({
      tradeDate,
      open,
      high,
      low,
      close,
      volume,
      turnoverRate,
      amount,
      rawOpen: open,
      rawHigh: high,
      rawLow: low,
      rawClose: close,
      preCloseEx,
    });
    px = close;

    const inBear = i >= 120 && i <= 175;
    idx300 =
      Math.round(
        idx300 * (1 + (inBear ? -0.007 : 0.0038 + Math.sin(i * 0.2) * 0.003)) * 100,
      ) / 100;
    idxCy =
      Math.round(
        idxCy * (1 + (inBear ? -0.009 : 0.0045 + Math.cos(i * 0.22) * 0.004)) * 100,
      ) / 100;
    idx1000 =
      Math.round(
        idx1000 * (1 + (inBear ? -0.0085 : 0.0042 + Math.sin(i * 0.24) * 0.0035)) * 100,
      ) / 100;
    csi300.push({ tradeDate, close: idx300 });
    chinext.push({ tradeDate, close: idxCy });
    csi1000.push({ tradeDate, close: idx1000 });
  }

  const asOf = bars.at(-1)!.tradeDate;
  const demoLiveBreadth: NonNullable<ChanlunKlineResponse['liveBreadth']> = {
    asOf,
    pctAboveMa20: 0.56,
    limitUpCount: 58,
    limitDownCount: 6,
    explodedCount: 18,
    explodedRate: 0.2368,
    blastRate1d: 0.2368,
    blastRate3d: 0.265,
    yestLuPrem1d: 0.0215,
    yestLuPrem3d: 0.0195,
    maxHeight: 5,
    promoRate: 0.24,
    source: 'demo_fixture',
  };
  const breadthSeries = computeCausalBreadthSeries({
    csi300Bars: csi300,
    chinextBars: chinext,
    csi1000Bars: csi1000,
    liveBreadthSnapshot: demoLiveBreadth,
  });
  const latestBreadthPt = breadthSeries.at(-1) ?? null;
  const sentimentTelemetry = evaluateAShareV3Regime(latestBreadthPt, boardTag, {
    recommendedMaxSlots: 8,
  });
  const sentimentSeries = breadthSeries.map((pt) => {
    const ev = evaluateAShareV3Regime(pt, boardTag, { recommendedMaxSlots: 8 });
    return {
      date: pt.date,
      state: ev.state,
      stateCn: ev.stateCn,
      pctAboveMa20: ev.pctAboveMa20,
      dBreadth5: ev.dBreadth5,
      limitUpCount: ev.limitUpCount,
      limitDownCount: ev.limitDownCount,
      explodedCount: ev.explodedCount,
      blastRate1d: ev.blastRate1d,
      blastRate3d: ev.blastRate3d,
      yestLuPrem1d: ev.yestLuPrem1d,
      yestLuPrem3d: ev.yestLuPrem3d,
      maxHeight: ev.maxHeight,
      regimeBudgetPct: ev.regimeBudgetPct,
      recommendedSlots: ev.recommendedSlots,
      isProxyTelemetry: ev.isProxyTelemetry,
    };
  });

  return {
    code,
    name: DEMO_NAMES[code] ?? `演示标的 ${code}`,
    market,
    limitPct,
    boardTag,
    asOf,
    source: 'demo_fixture',
    bars,
    benchmarks: { csi300, chinext, csi1000 },
    liveBreadth: demoLiveBreadth,
    sentimentTelemetry,
    sentimentSeries,
  };
}
