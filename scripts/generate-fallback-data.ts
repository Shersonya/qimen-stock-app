import { renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { filterLimitUpStocks } from '@/lib/services/limit-up';
import { assertLiveLimitUpGenerationSource } from '@/lib/fallback-data/generation';
import { getStockListingInfo } from '@/lib/services/stock-data';
import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import { mapWithConcurrency } from '@/lib/utils/async';

const OUTPUT_LIMIT_UP_PATH = path.join(process.cwd(), 'data/limit-up-fallback.generated.json');
const OUTPUT_MARKET_SCREEN_PATH = path.join(
  process.cwd(),
  'data/market-screen-fallback.generated.json',
);
const FALLBACK_MARKET_SCREEN_LIMIT = 150;
const LISTING_INFO_CONCURRENCY = 6;

function assertUsableFallbackData(
  limitUp: Awaited<ReturnType<typeof collectAllLimitUpItems>>,
  marketScreen: Awaited<ReturnType<typeof buildMarketScreenFallback>>,
) {
  if (limitUp.items.length === 0 || limitUp.tradingDates.length === 0) {
    throw new Error('涨停备用数据为空，拒绝覆盖现有快照。');
  }

  const expectedCandidates = Math.min(
    FALLBACK_MARKET_SCREEN_LIMIT,
    limitUp.items.length,
  );
  const minimumUsableItems = Math.max(1, Math.floor(expectedCandidates * 0.8));
  if (marketScreen.items.length < minimumUsableItems) {
    throw new Error(
      `奇门备用数据仅生成 ${marketScreen.items.length}/${expectedCandidates} 条，` +
        `低于验收门槛 ${minimumUsableItems}，拒绝覆盖现有快照。`,
    );
  }
}

function replaceFallbackFilesFromStaging(files: Array<{ path: string; value: unknown }>) {
  const stagedFiles = files.map((file) => ({
    ...file,
    temporaryPath: `${file.path}.tmp-${process.pid}`,
  }));

  try {
    for (const file of stagedFiles) {
      writeFileSync(file.temporaryPath, `${JSON.stringify(file.value, null, 2)}\n`, 'utf8');
    }
    for (const file of stagedFiles) {
      renameSync(file.temporaryPath, file.path);
    }
  } finally {
    for (const file of stagedFiles) {
      rmSync(file.temporaryPath, { force: true });
    }
  }
}

async function collectAllLimitUpItems() {
  const firstPage = await filterLimitUpStocks({
    lookbackDays: 30,
    minLimitUpCount: 1,
    excludeST: false,
    excludeKechuang: false,
    excludeNewStock: false,
    sortBy: 'limitUpCount',
    sortOrder: 'desc',
    page: 1,
    pageSize: 200,
  });
  assertLiveLimitUpGenerationSource(firstPage);
  const totalPages = Math.max(1, Math.ceil(firstPage.total / firstPage.pageSize));
  const remainingPages = await mapWithConcurrency(
    Array.from({ length: Math.max(0, totalPages - 1) }, (_unused, index) => index + 2),
    2,
    async (page) => {
      const response = await filterLimitUpStocks({
          lookbackDays: 30,
          minLimitUpCount: 1,
          excludeST: false,
          excludeKechuang: false,
          excludeNewStock: false,
          sortBy: 'limitUpCount',
          sortOrder: 'desc',
          page,
          pageSize: 200,
        });
      assertLiveLimitUpGenerationSource(response);

      return response.items;
    },
  );

  const items = [firstPage.items, ...remainingPages].flat();
  const tradingDates = Array.from(
    new Set(items.flatMap((item) => item.limitUpDates)),
  ).sort((left, right) => left.localeCompare(right));

  return {
    source: 'live',
    generatedAt: new Date().toISOString(),
    filterDate: firstPage.filterDate,
    lookbackDays: firstPage.lookbackDays,
    tradingDates,
    items,
  };
}

async function buildMarketScreenFallback(limitUpItems: Awaited<ReturnType<typeof collectAllLimitUpItems>>) {
  const selected = limitUpItems.items.slice(0, FALLBACK_MARKET_SCREEN_LIMIT);
  const enriched = await mapWithConcurrency(selected, LISTING_INFO_CONCURRENCY, async (item) => {
    try {
      const listing = await getStockListingInfo(item.stockCode);
      const snapshot = analyzeStockForMarketScreen({
        code: listing.code,
        name: listing.name,
        market: listing.market,
        listingDate: listing.listingDate,
      });

      return {
        ...snapshot,
        stock: {
          ...snapshot.stock,
          sector: item.sector ?? null,
        },
      };
    } catch {
      return null;
    }
  });

  return {
    source: 'live' as const,
    generatedAt: new Date().toISOString(),
    sourceFilterDate: limitUpItems.filterDate,
    items: enriched.filter((item): item is NonNullable<typeof item> => Boolean(item)),
  };
}

async function main() {
  const limitUp = await collectAllLimitUpItems();
  const marketScreen = await buildMarketScreenFallback(limitUp);

  assertUsableFallbackData(limitUp, marketScreen);
  replaceFallbackFilesFromStaging([
    { path: OUTPUT_LIMIT_UP_PATH, value: limitUp },
    { path: OUTPUT_MARKET_SCREEN_PATH, value: marketScreen },
  ]);

  console.log(
    JSON.stringify(
      {
        limitUpItems: limitUp.items.length,
        limitUpTradingDates: limitUp.tradingDates.length,
        marketScreenItems: marketScreen.items.length,
        outputLimitUp: OUTPUT_LIMIT_UP_PATH,
        outputMarketScreen: OUTPUT_MARKET_SCREEN_PATH,
      },
      null,
      2,
    ),
  );
}

void main();
