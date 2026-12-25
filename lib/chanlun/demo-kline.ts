import type { ChanlunKlineResponse } from '@/app/api/chanlun/kline/route';
import { getAShareLimitPct } from '@/lib/chanlun/engine';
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
  const seed = Number(code.slice(-3)) || 308;
  const count = 340;

  const bars: ChanlunKlineResponse['bars'] = [];
  const csi300: ChanlunKlineResponse['benchmarks']['csi300'] = [];
  const chinext: ChanlunKlineResponse['benchmarks']['chinext'] = [];

  let px = 45 + (seed % 65);
  let idx300 = 3600;
  let idxCy = 2050;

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
    const rawRet = Math.max(-(limitPct / 100) * 0.88, Math.min((limitPct / 100) * 0.88, drift + wave));
    const open = Math.max(5, Math.round(px * (1 + rawRet * 0.25) * 100) / 100);
    const close = Math.max(5, Math.round(px * (1 + rawRet) * 100) / 100);
    const high = Math.round(Math.max(open, close) * 1.018 * 100) / 100;
    const low = Math.max(4, Math.round(Math.min(open, close) * 0.982 * 100) / 100);
    const volume = Math.round(
      1_200_000 * (close > open ? 1.45 : 0.72) * (1 + 0.35 * Math.abs(Math.sin(i * 0.29))),
    );

    bars.push({ tradeDate, open, high, low, close, volume });
    px = close;

    const inBear = i >= 120 && i <= 175;
    idx300 = Math.round(idx300 * (1 + (inBear ? -0.007 : 0.0038 + Math.sin(i * 0.2) * 0.003)) * 100) / 100;
    idxCy = Math.round(idxCy * (1 + (inBear ? -0.009 : 0.0045 + Math.cos(i * 0.22) * 0.004)) * 100) / 100;
    csi300.push({ tradeDate, close: idx300 });
    chinext.push({ tradeDate, close: idxCy });
  }

  return {
    code,
    name: DEMO_NAMES[code] ?? `演示标的 ${code}`,
    market,
    limitPct,
    asOf: bars.at(-1)!.tradeDate,
    source: 'demo_fixture',
    bars,
    benchmarks: { csi300, chinext },
  };
}
