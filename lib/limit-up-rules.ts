import { getSupportedMarketFromStockCode } from '@/lib/markets';
import { isStStockName } from '@/lib/services/stock-data';

export const RECENT_LIMIT_UP_LOOKBACK_DAYS = 30;

export type RecentLimitUpSummary = {
  hasLimitUp: boolean;
  limitUpCount: number;
  limitUpDates: string[];
  lastLimitUpDate?: string;
  lookbackTradingDays: number;
};

export function getLimitUpThreshold(stockCode: string, stockName?: string): number {
  const market = getSupportedMarketFromStockCode(stockCode);

  if (market === 'BJ') {
    return 1.299;
  }

  if (
    market === 'STAR' ||
    market === 'CYB' ||
    /^688/.test(stockCode) ||
    /^3/.test(stockCode)
  ) {
    return 1.199;
  }

  if (stockName && isStStockName(stockName)) {
    return 1.049;
  }

  return 1.099;
}

export function isLimitUp(
  close: number,
  prevClose: number,
  stockCode: string,
  stockName?: string,
): boolean {
  if (!(close > 0) || !(prevClose > 0)) {
    return false;
  }

  const threshold = getLimitUpThreshold(stockCode, stockName);

  return close / prevClose >= threshold - 1e-6;
}

export function summarizeRecentLimitUpCloses(
  bars: ReadonlyArray<{ date: string; close: number }>,
  stockCode: string,
  stockName?: string,
  lookbackTradingDays = RECENT_LIMIT_UP_LOOKBACK_DAYS,
): RecentLimitUpSummary {
  const windowDays = Math.max(1, Math.floor(lookbackTradingDays));

  if (bars.length < 2) {
    return {
      hasLimitUp: false,
      limitUpCount: 0,
      limitUpDates: [],
      lookbackTradingDays: windowDays,
    };
  }

  const startIndex = Math.max(1, bars.length - windowDays);
  const limitUpDates: string[] = [];

  for (let index = startIndex; index < bars.length; index += 1) {
    const current = bars[index];
    const previous = bars[index - 1];

    if (
      current &&
      previous &&
      isLimitUp(current.close, previous.close, stockCode, stockName)
    ) {
      limitUpDates.push(current.date);
    }
  }

  return {
    hasLimitUp: limitUpDates.length > 0,
    limitUpCount: limitUpDates.length,
    limitUpDates,
    lastLimitUpDate: limitUpDates.at(-1),
    lookbackTradingDays: windowDays,
  };
}
