import { decodeDaily } from '@/lib/services/snapshot';
import { fromListings } from './listing-source';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { buildMarketStockPool } from '@/lib/services/market-screen';
import { buildScanSnapshot } from '@/lib/services/tdx-scan';
import { getStockDailyHistory } from '@/lib/services/stock-history';
import { filterLimitUpStocks } from '@/lib/services/limit-up';
import { getShanghaiDateString, shiftDateString } from '@/lib/utils/date';
import { assertLiveLimitUpGenerationSource } from '@/lib/fallback-data/generation';
import { mapWithConcurrency } from '@/lib/utils/async';
import type { Market } from '@/lib/contracts/qimen';

const instruments: [string, Market, string][] = [
  ['000001', 'SH', '上证指数'],
  ['399001', 'SZ', '深证成指'],
  ['399006', 'SZ', '创业板指'],
  ['000688', 'SH', '科创50'],
];

async function collect() {
  const now = new Date();
  const date = getShanghaiDateString(now);
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      timeZone: 'Asia/Shanghai',
    }).format(now),
  );
  const end = hour < 16 ? shiftDateString(date, -1) : date;
  const indices = await Promise.all(
    instruments.map(async ([code, market, name]) => {
      const history = await getStockDailyHistory(code, market, {
        beg: shiftDateString(end, -110).replaceAll('-', ''),
        end: end.replaceAll('-', ''),
      });
      const rows = history.filter((r) => r.tradeDate <= end).slice(-45);
      if (
        rows.length < 30 ||
        rows.some(
          (r, i) =>
            !(r.close > 0) || (i > 0 && r.tradeDate <= rows[i - 1].tradeDate),
        )
      )
        throw Error('指数日线不完整 ' + name);
      return {
        code,
        name,
        points: rows.map((r) => [r.tradeDate, r.close] as const),
      };
    }),
  );
  const asOf = indices[0].points.at(-1)![0];
  if (
    indices.some((i) => i.points.at(-1)?.[0] !== asOf) ||
    asOf < shiftDateString(date, -12)
  )
    throw Error('指数日期不匹配或过旧');
  console.log('四项指数已核对', asOf);
  const market = await buildMarketStockPool();
  let universeDate = asOf;
  const useListings =
    market.source !== 'live_market_pool' || market.items.length < 4500;
  if (useListings) {
    try {
      market.items = await fromListings(asOf);
    } catch (error) {
      console.warn(
        '上市名录更新失败',
        error instanceof Error ? error.message : 'unknown',
      );
      const previous = decodeDaily(
        JSON.parse(
          readFileSync(
            process.env.PREVIOUS_MARKET ?? 'data/market-v2.json',
            'utf8',
          ),
        ).body,
      );
      universeDate = previous.universeDate ?? previous.asOf;
      if (universeDate < shiftDateString(asOf, -10) || universeDate > asOf)
        throw error;
      market.items = previous.market;
      console.log('沿用已验证名录', universeDate);
    }
    console.log('东方财富上市资料样本', market.items.length);
  }
  const stocks = market.items.map((i) => i.stock);
  if (
    stocks.length < 4500 ||
    new Set(stocks.map((i) => i.code)).size !== stocks.length
  )
    throw Error('市场样本缺失或重复 ' + stocks.length);

  console.log('上市盘', stocks.length, asOf);
  const limitRequest = {
    lookbackDays: 30,
    excludeKechuang: false,
    excludeST: false,
    excludeNewStock: false,
    pageSize: 200,
    endDate: asOf,
  };
  const first = await filterLimitUpStocks(limitRequest);
  assertLiveLimitUpGenerationSource(first);
  if (first.filterDate !== asOf || !first.total) throw Error('涨停数据不同步');
  const pages = await mapWithConcurrency(
    Array.from({ length: Math.ceil(first.total / 200) - 1 }, (_, i) => i + 2),
    2,
    async (page) => {
      const chunk = await filterLimitUpStocks({ ...limitRequest, page });
      assertLiveLimitUpGenerationSource(chunk);
      if (chunk.filterDate !== asOf || chunk.total !== first.total)
        throw Error('涨停分页数据有变化');
      return chunk.items;
    },
  );
  const items = [first.items, ...pages].flat();
  const tradingDates = [
    ...new Set(items.flatMap((i) => i.limitUpDates)),
  ].sort();
  if (
    items.length !== first.total ||
    new Set(items.map((i) => i.stockCode)).size !== items.length ||
    tradingDates.at(-1) !== asOf ||
    tradingDates.length < 5
  )
    throw Error('涨停快照缺页');
  const limit = {
    source: 'live',
    generatedAt: now.toISOString(),
    filterDate: asOf,
    lookbackDays: tradingDates.length,
    tradingDates,
    items,
  };
  console.log('涨停池', items.length, tradingDates.length);
  const scan = await buildScanSnapshot(
    {
      signalType: 'both',
      minSignalStrength: -Infinity,
      requireMaUp: false,
      requireFiveLinesBull: false,
      requireRecentLimitUp30d: false,
      maxBiasRate: Infinity,
      page: 1,
      pageSize: 200,
    },
    asOf,
    { source: 'market_pool', items: stocks },
  );
  console.log('日线指标', scan.processedHistoryCount, scan.items.length);
  if (scan.processedHistoryCount < stocks.length * 0.8)
    throw Error('日线覆盖不足');
  const history: Record<
    string,
    Awaited<ReturnType<typeof getStockDailyHistory>>
  > = {};
  for (const code of ['600519', '000001', '300750']) {
    const stock = stocks.find((s) => s.code === code);
    if (!stock) continue;
    const bars = await getStockDailyHistory(code, stock.market, {
      beg: shiftDateString(asOf, -425),
      end: asOf,
    });
    history[code] = bars.filter((b) => b.tradeDate <= asOf).slice(-241);
  }
  const packet = {
    schema: 2,
    history,
    universeDate,
    origin: useListings ? 'listings' : 'market',
    asOf,
    generatedAt: new Date().toISOString(),
    indices,
    market: market.items,
    limit,
    scan: { ...scan, items: scan.items.filter((i) => i.signalDate === asOf) },
  };
  const body = gzipSync(JSON.stringify(packet), { level: 9 }).toString(
    'base64',
  );
  const path = process.env.SNAPSHOT_FILE || 'data/market-v2.json';
  decodeDaily(body);
  writeFileSync(path + '.tmp', JSON.stringify({ body }) + '\n');
  renameSync(path + '.tmp', path);
  console.log('OK', body.length, packet.scan.items.length);
}
void collect().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
