import { NextRequest, NextResponse } from 'next/server';

import { MOCK_STOCKS } from '@/data/stocks';
import {
  computeCausalBreadthSeries,
  evaluateAShareV3Regime,
  type AShareV3SentimentEvaluation,
  type AShareV3SentimentState,
  type AShareV3SentimentStateCn,
} from '@/lib/chanlun/backtest';
import {
  getAShareBoardTag,
  getAShareLimitPct,
  type AShareBoardTag,
} from '@/lib/chanlun/engine';
import { ERROR_CODES, type Market } from '@/lib/contracts/qimen';
import { AppError, toErrorResponse } from '@/lib/errors';
import { getSupportedMarketFromStockCode, getTencentMarketPrefix } from '@/lib/markets';
import { getSharedT1Freeze } from '@/lib/services/dragon-head-v2-t1';
import { getStockDailyHistory } from '@/lib/services/stock-history';
import { getShanghaiDateString, shiftDateString } from '@/lib/utils/date';
import { fetchWithTimeout } from '@/lib/utils/fetch';

export const runtime = 'nodejs';

export type ChanlunKlineBar = {
  tradeDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnoverRate?: number;
  amount?: number;
  rawOpen?: number;
  rawHigh?: number;
  rawLow?: number;
  rawClose?: number;
  preCloseEx?: number;
};

export type ChanlunBenchmarkPoint = {
  tradeDate: string;
  close: number;
};

export type ChanlunLiveBreadthSnapshot = {
  asOf: string;
  pctAboveMa20: number | null;
  limitUpCount: number;
  limitDownCount: number;
  explodedCount: number;
  explodedRate: number;
  blastRate1d?: number | null;
  blastRate3d?: number | null;
  yestLuPrem1d?: number | null;
  yestLuPrem3d?: number | null;
  maxHeight?: number | null;
  promoRate?: number | null;
  source?: string;
};

export type ChanlunSentimentSeriesPoint = {
  date: string;
  state: AShareV3SentimentState;
  stateCn: AShareV3SentimentStateCn;
  pctAboveMa20: number | null;
  dBreadth5: number;
  limitUpCount: number;
  limitDownCount: number;
  explodedCount: number;
  blastRate1d: number;
  blastRate3d: number;
  yestLuPrem1d: number;
  yestLuPrem3d: number;
  maxHeight: number;
  regimeBudgetPct: number;
  recommendedSlots: number;
  isProxyTelemetry: boolean;
};

export type ChanlunKlineResponse = {
  code: string;
  name: string;
  market: Market;
  limitPct: number;
  boardTag?: AShareBoardTag;
  asOf: string;
  source: string;
  bars: ChanlunKlineBar[];
  benchmarks: {
    csi300: ChanlunBenchmarkPoint[];
    chinext: ChanlunBenchmarkPoint[];
    csi1000?: ChanlunBenchmarkPoint[];
  };
  liveBreadth?: ChanlunLiveBreadthSnapshot | null;
  sentimentTelemetry?: AShareV3SentimentEvaluation | null;
  sentimentSeries?: ChanlunSentimentSeriesPoint[];
};

const QUICK_SAMPLE_NAMES: Record<string, string> = {
  '300308': '中际旭创',
  '601138': '工业富联',
  '300059': '东方财富',
  '002594': '比亚迪',
  '600519': '贵州茅台',
  '601012': '隆基绿能',
  '300750': '宁德时代',
  '000001': '平安银行',
};

const stockNameMap = new Map<string, string>(
  MOCK_STOCKS.map((item) => [item.code, item.name]),
);

const CACHE_TTL_MS = 5 * 60 * 1000;
const BENCHMARK_CACHE_TTL_MS = 15 * 60 * 1000;
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';

const klineCache = new Map<string, { expiresAt: number; payload: ChanlunKlineResponse }>();
let benchmarkCache: {
  expiresAt: number;
  csi300: ChanlunBenchmarkPoint[];
  chinext: ChanlunBenchmarkPoint[];
  csi1000: ChanlunBenchmarkPoint[];
} | null = null;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function resolveStockName(code: string): string {
  return stockNameMap.get(code) ?? QUICK_SAMPLE_NAMES[code] ?? code;
}

type CorporateAction = {
  cashDiv: number;
  bonusShares: number;
  rightsShares: number;
  rightsPrice: number;
};

function parseTencentCorporateAction(ca: unknown): CorporateAction {
  if (!ca || typeof ca !== 'object') {
    return { cashDiv: 0, bonusShares: 0, rightsShares: 0, rightsPrice: 0 };
  }
  const rec = ca as Record<string, unknown>;
  const content = String(rec.FHcontent ?? rec.content ?? '');
  let cashDiv = 0;
  let bonusShares = 0;
  let rightsShares = 0;
  let rightsPrice = 0;

  const mCash = content.match(/(\d+(?:\.\d+)?)\s*派\s*(\d+(?:\.\d+)?)\s*元/);
  if (mCash) {
    const base = Number(mCash[1]) || 10;
    cashDiv = Number(mCash[2]) / base;
  } else if (rec.fh_sh !== undefined && Number.isFinite(Number(rec.fh_sh))) {
    cashDiv = Number(rec.fh_sh) / 10;
  }

  const mZhuan = content.match(/(\d+(?:\.\d+)?)\s*转\s*(\d+(?:\.\d+)?)\s*股/);
  if (mZhuan) {
    const base = Number(mZhuan[1]) || 10;
    bonusShares += Number(mZhuan[2]) / base;
  }
  const mSong = content.match(/(\d+(?:\.\d+)?)\s*送\s*(\d+(?:\.\d+)?)\s*股/);
  if (mSong) {
    const base = Number(mSong[1]) || 10;
    bonusShares += Number(mSong[2]) / base;
  }
  if (bonusShares === 0) {
    if (rec.sz_sh !== undefined && Number.isFinite(Number(rec.sz_sh))) {
      bonusShares += Number(rec.sz_sh) / 10;
    }
    if (rec.zz_sh !== undefined && Number.isFinite(Number(rec.zz_sh))) {
      bonusShares += Number(rec.zz_sh) / 10;
    }
  }

  const mPei = content.match(/(\d+(?:\.\d+)?)\s*配\s*(\d+(?:\.\d+)?)\s*股/);
  const mPeiPx = content.match(/配股价\s*(\d+(?:\.\d+)?)/);
  if (mPei && mPeiPx) {
    const base = Number(mPei[1]) || 10;
    rightsShares = Number(mPei[2]) / base;
    rightsPrice = Number(mPeiPx[1]);
  }

  return { cashDiv, bonusShares, rightsShares, rightsPrice };
}

type RawTencentBar = {
  tradeDate: string;
  rawOpen: number;
  rawHigh: number;
  rawLow: number;
  rawClose: number;
  volume: number;
  turnoverRate?: number;
  amount: number;
  ca: Record<string, unknown> | null;
};

/**
 * Fetch raw daily OHLCV + turnoverRate + amount + corporate actions from Tencent public feed
 * and construct multiplicative QFQ bars (zero additive-QFQ distortion, exact raw cent-rounded limits).
 */
async function fetchTencentRawMicrostructureBars(
  code: string,
  market: Market,
  startDate: string,
  endDate: string,
): Promise<ChanlunKlineBar[]> {
  const sym = `${getTencentMarketPrefix(market)}${code}`;
  const midDate = shiftDateString(endDate, -680);
  const windows: Array<[string, string]> = [
    [startDate, midDate],
    [shiftDateString(midDate, -10), endDate],
  ];

  const responses = await Promise.all(
    windows.map(async ([winBeg, winEnd]) => {
      try {
        const url = `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=${sym},day,${winBeg},${winEnd},640,`;
        const res = await fetchWithTimeout(
          url,
          {
            cache: 'no-store',
            headers: {
              accept: 'application/json,text/plain,*/*',
              'user-agent': USER_AGENT,
            },
          },
          4500,
        );
        if (!res.ok) return [] as unknown[][];
        const json = (await res.json()) as {
          data?: Record<string, { day?: unknown[][]; qfqday?: unknown[][] }>;
        };
        const node = json?.data?.[sym];
        return node?.day ?? node?.qfqday ?? [];
      } catch {
        return [] as unknown[][];
      }
    }),
  );

  const byDate = new Map<string, RawTencentBar>();
  for (const rows of responses) {
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const tradeDate = String(row[0] ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) continue;
      const rawOpen = Number(row[1]);
      const rawClose = Number(row[2]);
      const rawHigh = Number(row[3]);
      const rawLow = Number(row[4]);
      const volume = Number(row[5]);
      if (
        !Number.isFinite(rawOpen) ||
        !Number.isFinite(rawClose) ||
        !Number.isFinite(rawHigh) ||
        !Number.isFinite(rawLow) ||
        rawOpen <= 0 ||
        rawClose <= 0 ||
        rawHigh <= 0 ||
        rawLow <= 0 ||
        rawHigh < Math.max(rawOpen, rawClose) ||
        rawLow > Math.min(rawOpen, rawClose)
      ) {
        continue;
      }

      const caObj =
        row.length > 6 && row[6] && typeof row[6] === 'object'
          ? (row[6] as Record<string, unknown>)
          : null;
      const turnRaw = row.length > 7 && row[7] !== '' && row[7] != null ? Number(row[7]) : NaN;
      const amtWanRaw = row.length > 8 && row[8] !== '' && row[8] != null ? Number(row[8]) : NaN;
      const vol = Number.isFinite(volume) && volume >= 0 ? volume : 0;
      const amount =
        Number.isFinite(amtWanRaw) && amtWanRaw > 0
          ? Math.round(amtWanRaw * 10_000)
          : Math.round(vol * 100 * rawClose);

      const prev = byDate.get(tradeDate);
      const mergedCa =
        caObj && Object.keys(caObj).length > 0 ? caObj : (prev?.ca ?? null);

      byDate.set(tradeDate, {
        tradeDate,
        rawOpen,
        rawHigh,
        rawLow,
        rawClose,
        volume: vol,
        ...(Number.isFinite(turnRaw) && turnRaw >= 0 ? { turnoverRate: round4(turnRaw) } : {}),
        amount,
        ca: mergedCa,
      });
    }
  }

  const rawSorted = Array.from(byDate.values()).sort((a, b) =>
    a.tradeDate.localeCompare(b.tradeDate),
  );
  if (rawSorted.length < 25) return [];

  // Build multiplicative adjustment factors forward, then normalize to latest bar = 1.0 (multiplicative QFQ)
  const hfqFactors = new Array<number>(rawSorted.length);
  const preCloseExArr = new Array<number>(rawSorted.length);
  let hfq = 1.0;

  for (let i = 0; i < rawSorted.length; i += 1) {
    const b = rawSorted[i]!;
    let preCloseEx = i > 0 ? rawSorted[i - 1]!.rawClose : b.rawOpen;

    if (i > 0 && b.ca) {
      const ca = parseTencentCorporateAction(b.ca);
      if (ca.cashDiv > 0 || ca.bonusShares > 0 || ca.rightsShares > 0) {
        const prevC = rawSorted[i - 1]!.rawClose;
        const denom = 1 + ca.bonusShares + ca.rightsShares;
        const calcEx = (prevC - ca.cashDiv + ca.rightsShares * ca.rightsPrice) / denom;
        if (calcEx > 0) {
          hfq *= prevC / calcEx;
          preCloseEx = calcEx;
        }
      }
    }

    hfqFactors[i] = hfq;
    preCloseExArr[i] = round2(preCloseEx);
  }

  const latestFactor = hfqFactors[rawSorted.length - 1] || 1.0;
  return rawSorted.map((b, i) => {
    const qfqMult = hfqFactors[i]! / latestFactor;
    return {
      tradeDate: b.tradeDate,
      open: round4(b.rawOpen * qfqMult),
      high: round4(b.rawHigh * qfqMult),
      low: round4(b.rawLow * qfqMult),
      close: round4(b.rawClose * qfqMult),
      volume: b.volume,
      ...(b.turnoverRate !== undefined ? { turnoverRate: b.turnoverRate } : {}),
      amount: b.amount,
      rawOpen: b.rawOpen,
      rawHigh: b.rawHigh,
      rawLow: b.rawLow,
      rawClose: b.rawClose,
      preCloseEx: preCloseExArr[i]!,
    };
  });
}

async function fetchIndexDailyCloses(
  tencentSym: string,
  emSecid: string,
  count = 950,
): Promise<ChanlunBenchmarkPoint[]> {
  try {
    const url = `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=${tencentSym},day,,,${count},qfq`;
    const response = await fetchWithTimeout(
      url,
      {
        cache: 'no-store',
        headers: {
          accept: 'application/json,text/plain,*/*',
          'user-agent': USER_AGENT,
        },
      },
      4500,
    );
    if (response.ok) {
      const json = (await response.json()) as {
        data?: Record<string, { qfqday?: unknown[][]; day?: unknown[][] }>;
      };
      const rows = json?.data?.[tencentSym]?.qfqday ?? json?.data?.[tencentSym]?.day ?? [];
      const points: ChanlunBenchmarkPoint[] = [];
      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const tradeDate = String(row[0] ?? '').trim();
        const close = Number(row[2]);
        if (/^\d{4}-\d{2}-\d{2}$/.test(tradeDate) && Number.isFinite(close) && close > 0) {
          points.push({ tradeDate, close });
        }
      }
      if (points.length >= 30) {
        return points;
      }
    }
  } catch {
    // Fallback to Eastmoney below
  }

  try {
    const url =
      `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${emSecid}&klt=101&fqt=1&lmt=${count}&end=20500101` +
      '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53';
    const response = await fetchWithTimeout(
      url,
      {
        cache: 'no-store',
        headers: {
          accept: 'application/json,text/plain,*/*',
          referer: 'https://quote.eastmoney.com/',
          'user-agent': USER_AGENT,
        },
      },
      4500,
    );
    if (response.ok) {
      const json = (await response.json()) as { data?: { klines?: string[] } };
      const points: ChanlunBenchmarkPoint[] = [];
      for (const line of json?.data?.klines ?? []) {
        const [tradeDate = '', , closeRaw = ''] = line.split(',');
        const close = Number(closeRaw);
        if (/^\d{4}-\d{2}-\d{2}$/.test(tradeDate) && Number.isFinite(close) && close > 0) {
          points.push({ tradeDate, close });
        }
      }
      if (points.length >= 30) {
        return points;
      }
    }
  } catch {
    // Ignore benchmark fetch failure so stock chart still renders
  }

  return [];
}

async function getBenchmarksCached(): Promise<{
  csi300: ChanlunBenchmarkPoint[];
  chinext: ChanlunBenchmarkPoint[];
  csi1000: ChanlunBenchmarkPoint[];
}> {
  if (benchmarkCache && Date.now() < benchmarkCache.expiresAt) {
    return {
      csi300: benchmarkCache.csi300,
      chinext: benchmarkCache.chinext,
      csi1000: benchmarkCache.csi1000,
    };
  }

  const [csi300, chinext, csi1000] = await Promise.all([
    fetchIndexDailyCloses('sh000300', '1.000300', 950),
    fetchIndexDailyCloses('sz399006', '0.399006', 950),
    fetchIndexDailyCloses('sh000852', '1.000852', 950),
  ]);

  if (csi300.length > 0 || chinext.length > 0 || csi1000.length > 0) {
    benchmarkCache = {
      expiresAt: Date.now() + BENCHMARK_CACHE_TTL_MS,
      csi300,
      chinext,
      csi1000,
    };
  }

  return { csi300, chinext, csi1000 };
}

async function getLiveBreadthSnapshotSafe(): Promise<ChanlunLiveBreadthSnapshot | null> {
  try {
    const loaded = await getSharedT1Freeze({ skipRemote: true });
    if (!loaded?.packet) return null;
    const { packet } = loaded;
    const rawPctAb20 = packet.marketBreadthThrottle?.pillars?.ma20BreadthPct ?? null;
    const pctAboveMa20 =
      rawPctAb20 !== null && Number.isFinite(rawPctAb20)
        ? round4(rawPctAb20 > 1 ? rawPctAb20 / 100 : rawPctAb20)
        : null;
    const rawZbRate = Number(packet.sentiment?.zbRate ?? 0);
    const explodedRate = Number.isFinite(rawZbRate)
      ? round4(rawZbRate > 1 ? rawZbRate / 100 : rawZbRate)
      : 0;
    const rawPrem = packet.sentiment?.prem;
    const yestLuPrem1d =
      rawPrem !== null && rawPrem !== undefined && Number.isFinite(Number(rawPrem))
        ? round4(Number(rawPrem) / 100)
        : null;
    const rawMaxLb = Number(packet.sentiment?.maxLb ?? 0);
    const maxHeight = Number.isFinite(rawMaxLb) && rawMaxLb >= 0 ? Math.round(rawMaxLb) : 0;
    const rawPromo = packet.sentiment?.promo;
    const promoRate =
      rawPromo !== null && rawPromo !== undefined && Number.isFinite(Number(rawPromo))
        ? round4(Number(rawPromo) > 1 ? Number(rawPromo) / 100 : Number(rawPromo))
        : null;

    return {
      asOf: packet.asOf,
      pctAboveMa20,
      limitUpCount: Number(packet.sentiment?.ztN ?? 0),
      limitDownCount: Number(packet.sentiment?.dtN ?? 0),
      explodedCount: Number(packet.sentiment?.zbN ?? 0),
      explodedRate,
      blastRate1d: explodedRate,
      blastRate3d: null,
      yestLuPrem1d,
      yestLuPrem3d: null,
      maxHeight,
      promoRate,
      source: packet.sentiment?.source ?? loaded.source,
    };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const rawCode = request.nextUrl.searchParams.get('code')?.trim() ?? '';
    const refresh = request.nextUrl.searchParams.get('refresh') === '1';

    if (!/^\d{6}$/.test(rawCode)) {
      throw new AppError(ERROR_CODES.INVALID_STOCK_CODE, 400, '请输入 6 位 A 股证券代码。');
    }

    const market = getSupportedMarketFromStockCode(rawCode);
    if (!market) {
      throw new AppError(ERROR_CODES.UNSUPPORTED_MARKET, 400, '暂不支持该代码所属板块。');
    }

    const cached = klineCache.get(rawCode);
    if (!refresh && cached && Date.now() < cached.expiresAt) {
      return NextResponse.json(cached.payload, {
        headers: { 'cache-control': 'no-store' },
      });
    }

    const today = getShanghaiDateString(new Date());
    // 3.5+ calendar years (~880 trading days) so 3Y backtest has full Chanlun warm-up
    const startDate = shiftDateString(today, -1350);
    const beg = startDate.replaceAll('-', '');
    const end = today.replaceAll('-', '');

    const [tencentRawBars, benchmarks, liveBreadth] = await Promise.all([
      fetchTencentRawMicrostructureBars(rawCode, market, startDate, today),
      getBenchmarksCached(),
      getLiveBreadthSnapshotSafe(),
    ]);

    let bars = tencentRawBars;
    let source = 'tencent_raw_mult_qfq';

    if (bars.length < 25) {
      const rawHistory = await getStockDailyHistory(rawCode, market, { beg, end });
      const dedup = new Map<string, ChanlunKlineBar>();
      for (const row of rawHistory) {
        if (
          /^\d{4}-\d{2}-\d{2}$/.test(row.tradeDate) &&
          Number.isFinite(row.open) &&
          Number.isFinite(row.high) &&
          Number.isFinite(row.low) &&
          Number.isFinite(row.close) &&
          row.open > 0 &&
          row.high > 0 &&
          row.low > 0 &&
          row.close > 0 &&
          row.high >= Math.max(row.open, row.close) &&
          row.low <= Math.min(row.open, row.close)
        ) {
          dedup.set(row.tradeDate, {
            tradeDate: row.tradeDate,
            open: row.open,
            high: row.high,
            low: row.low,
            close: row.close,
            volume: Number.isFinite(row.volume) && row.volume >= 0 ? row.volume : 0,
            ...(Number.isFinite(row.amount) && row.amount >= 0
              ? { amount: Math.round(row.amount) }
              : {}),
          });
        }
      }
      bars = Array.from(dedup.values()).sort((a, b) =>
        a.tradeDate.localeCompare(b.tradeDate),
      );
      source = 'eastmoney_tencent_sina_qfq';
    }

    if (bars.length < 25) {
      throw new AppError(
        ERROR_CODES.DATA_SOURCE_ERROR,
        502,
        `标的 ${rawCode} 有效日K线不足（${bars.length} 根），无法构建缠论结构。`,
      );
    }

    const boardTag = getAShareBoardTag(rawCode);
    const asOfDate = bars.at(-1)!.tradeDate;
    const breadthSeries = computeCausalBreadthSeries({
      csi300Bars: benchmarks.csi300,
      chinextBars: benchmarks.chinext,
      csi1000Bars: benchmarks.csi1000,
      liveBreadthSnapshot: liveBreadth,
    });
    const firstBarDate = bars[0]?.tradeDate ?? '';
    const sentimentSeries: ChanlunSentimentSeriesPoint[] = breadthSeries
      .filter((pt) => pt.date >= firstBarDate && pt.date <= asOfDate)
      .map((pt) => {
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
    const latestBreadthPt =
      breadthSeries.filter((pt) => pt.date <= asOfDate).at(-1) ?? null;
    const sentimentTelemetry = evaluateAShareV3Regime(latestBreadthPt, boardTag, {
      recommendedMaxSlots: 8,
    });

    const payload: ChanlunKlineResponse = {
      code: rawCode,
      name: resolveStockName(rawCode),
      market,
      limitPct: getAShareLimitPct(rawCode),
      boardTag,
      asOf: asOfDate,
      source,
      bars,
      benchmarks,
      liveBreadth,
      sentimentTelemetry,
      sentimentSeries,
    };

    klineCache.set(rawCode, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      payload,
    });

    return NextResponse.json(payload, {
      headers: { 'cache-control': 'no-store' },
    });
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);
    return NextResponse.json(body, { status: statusCode });
  }
}
