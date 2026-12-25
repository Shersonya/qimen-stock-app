import { NextRequest, NextResponse } from 'next/server';

import { MOCK_STOCKS } from '@/data/stocks';
import { getAShareLimitPct } from '@/lib/chanlun/engine';
import { ERROR_CODES, type Market } from '@/lib/contracts/qimen';
import { AppError, toErrorResponse } from '@/lib/errors';
import { getSupportedMarketFromStockCode } from '@/lib/markets';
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
};

export type ChanlunBenchmarkPoint = {
  tradeDate: string;
  close: number;
};

export type ChanlunKlineResponse = {
  code: string;
  name: string;
  market: Market;
  limitPct: number;
  asOf: string;
  source: string;
  bars: ChanlunKlineBar[];
  benchmarks: {
    csi300: ChanlunBenchmarkPoint[];
    chinext: ChanlunBenchmarkPoint[];
  };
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

const klineCache = new Map<string, { expiresAt: number; payload: ChanlunKlineResponse }>();
let benchmarkCache: {
  expiresAt: number;
  csi300: ChanlunBenchmarkPoint[];
  chinext: ChanlunBenchmarkPoint[];
} | null = null;

function resolveStockName(code: string): string {
  return stockNameMap.get(code) ?? QUICK_SAMPLE_NAMES[code] ?? code;
}

async function fetchIndexDailyCloses(
  tencentSym: string,
  emSecid: string,
  count = 950,
): Promise<ChanlunBenchmarkPoint[]> {
  // Primary: Tencent public qfq daily kline (zero Futu quota)
  try {
    const url = `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=${tencentSym},day,,,${count},qfq`;
    const response = await fetchWithTimeout(
      url,
      {
        cache: 'no-store',
        headers: {
          accept: 'application/json,text/plain,*/*',
          'user-agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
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

  // Fallback: Eastmoney public daily kline (zero Futu quota)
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
          'user-agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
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
}> {
  if (benchmarkCache && Date.now() < benchmarkCache.expiresAt) {
    return {
      csi300: benchmarkCache.csi300,
      chinext: benchmarkCache.chinext,
    };
  }

  const [csi300, chinext] = await Promise.all([
    fetchIndexDailyCloses('sh000300', '1.000300', 950),
    fetchIndexDailyCloses('sz399006', '0.399006', 950),
  ]);

  if (csi300.length > 0 || chinext.length > 0) {
    benchmarkCache = {
      expiresAt: Date.now() + BENCHMARK_CACHE_TTL_MS,
      csi300,
      chinext,
    };
  }

  return { csi300, chinext };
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
    const beg = shiftDateString(today, -1350).replaceAll('-', '');
    const end = today.replaceAll('-', '');

    const [rawHistory, benchmarks] = await Promise.all([
      getStockDailyHistory(rawCode, market, { beg, end }),
      getBenchmarksCached(),
    ]);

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
        });
      }
    }

    const bars = Array.from(dedup.values()).sort((a, b) =>
      a.tradeDate.localeCompare(b.tradeDate),
    );

    if (bars.length < 25) {
      throw new AppError(
        ERROR_CODES.DATA_SOURCE_ERROR,
        502,
        `标的 ${rawCode} 有效日K线不足（${bars.length} 根），无法构建缠论结构。`,
      );
    }

    const payload: ChanlunKlineResponse = {
      code: rawCode,
      name: resolveStockName(rawCode),
      market,
      limitPct: getAShareLimitPct(rawCode),
      asOf: bars.at(-1)!.tradeDate,
      source: 'eastmoney_tencent_sina_qfq',
      bars,
      benchmarks,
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
