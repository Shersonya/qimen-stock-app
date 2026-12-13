import { gunzipSync } from 'node:zlib';
import packaged from '@/data/market-v2.json';
import type { MarketScreenAnalysisSnapshot } from '@/lib/qimen/analysis';
import type { BundledLimitUpSnapshot } from '@/lib/fallback-data/limit-up';
import type { TdxScanResult } from '@/lib/tdx/types';
import type { IndexSeries } from '@/lib/contracts/qimen';
import { getShanghaiDateString, shiftDateString } from '@/lib/utils/date';

export type DailySnapshot = {
  schema: 2;
  history?: Record<string, import('./stock-history').StockHistoryPoint[]>;
  origin: 'market' | 'listings';
  universeDate?: string;
  asOf: string;
  generatedAt: string;
  market: MarketScreenAnalysisSnapshot[];
  indices: IndexSeries[];
  limit: BundledLimitUpSnapshot;
  scan: {
    items: TdxScanResult[];
    processedHistoryCount: number;
    universeSize: number;
    scanDate: string;
  };
};

export function decodeDaily(body: string): DailySnapshot {
  if (!body || body.length > 6_000_000) throw Error('快照大小异常');
  const data: DailySnapshot = JSON.parse(
    gunzipSync(Buffer.from(body, 'base64'), {
      maxOutputLength: 32 * 1024 * 1024,
    }).toString(),
  );
  if (
    data.schema !== 2 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.asOf) ||
    data.asOf > getShanghaiDateString() ||
    !Number.isFinite(Date.parse(data.generatedAt)) ||
    data.market.length < 4500 ||
    data.market.length > 10000 ||
    new Set(data.market.map((i) => i.stock.code)).size !== data.market.length ||
    !data.market.every(
      (i) =>
        i.patternInput?.stock_id === i.stock.code &&
        i.stock.listingDate <= data.asOf,
    ) ||
    data.indices.length !== 4 ||
    new Set(data.indices.map((i) => i.code)).size !== 4 ||
    data.indices.some(
      (i) =>
        i.points.length < 30 ||
        i.points.at(-1)?.[0] !== data.asOf ||
        i.points.some(
          ([day, v], j) =>
            !Number.isFinite(v) ||
            v <= 0 ||
            (j > 0 && day <= i.points[j - 1][0]),
        ),
    ) ||
    data.limit.tradingDates.at(-1) !== data.asOf ||
    data.limit.tradingDates.length < 5 ||
    data.scan.processedHistoryCount < data.market.length * 0.8 ||
    data.scan.processedHistoryCount > data.market.length ||
    Object.values(data.history ?? {}).some((rows) =>
      rows.some(
        (r, i) =>
          r.tradeDate > data.asOf ||
          !(r.close > 0) ||
          (i > 0 && r.tradeDate <= rows[i - 1].tradeDate),
      ),
    ) ||
    data.limit.filterDate !== data.asOf ||
    !data.limit.items.length ||
    data.scan.scanDate !== data.asOf ||
    data.scan.universeSize !== data.market.length ||
    !Number.isFinite(data.scan.processedHistoryCount) ||
    data.scan.items.some((i) => i.signalDate !== data.asOf)
  )
    throw Error('市场快照不同步或缺失');
  return data;
}

export function dailyNotice(data: DailySnapshot) {
  const source =
    data.origin === 'listings' ? '东方财富上市资料' : '东方财富市场列表';
  return (
    (data.universeDate && data.universeDate < data.asOf
      ? '沿用 ' + data.universeDate + ' 名录'
      : source) +
    ' · ' +
    data.market.length +
    ' 只 · ' +
    data.asOf +
    ' 收盘快照' +
    (data.asOf < shiftDateString(getShanghaiDateString(), -3)
      ? ' · 已过期，仅供历史研究'
      : ' · 非实时')
  );
}
let current: DailySnapshot | undefined;
let body = packaged.body;
export async function dailyPacket() {
  await dailySnapshot();
  return { body };
}
let nextCheck = 0;
let pending: Promise<void> | undefined;
export async function dailySnapshot() {
  if (process.env.QIMEN_COLLECT === '1') return;
  current ??= decodeDaily(packaged.body);
  if (
    Date.now() >= nextCheck &&
    getShanghaiDateString() >
      getShanghaiDateString(new Date(current.generatedAt))
  ) {
    pending ??= (async () => {
      try {
        const response = await fetch(
          'https://raw.githubusercontent.com/Shersonya/qimen-stock-app/market-data/data/market-v2.json',
          {
            cache: 'no-store',
            signal: AbortSignal.timeout(1200),
          },
        );
        if (!response.ok) return;
        const packet = await response.json();
        const incoming = decodeDaily(packet.body);
        if (
          current &&
          incoming.asOf >= current.asOf &&
          incoming.generatedAt > current.generatedAt
        ) {
          current = incoming;
          body = packet.body;
        }
      } catch {
        /* The validated local edition remains available offline. */
      } finally {
        nextCheck = Date.now() + 600_000;
        pending = undefined;
      }
    })();
    await pending;
  }
  return current;
}
