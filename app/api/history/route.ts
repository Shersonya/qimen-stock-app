import { NextRequest, NextResponse } from 'next/server';
import {
  getResearchHistory,
  resolveLastCompletedChinaDate,
} from '@/lib/services/backtest';
import { getStockListingInfo } from '@/lib/services/stock-data';
import { readGuardedJson } from '@/lib/utils/api-guard';
import { shiftDateString } from '@/lib/utils/date';
import { toErrorResponse } from '@/lib/errors';

export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  try {
    const { stockCode } = await readGuardedJson<{ stockCode: string }>(
      request,
      { rateLimit: { scope: 'history', maxRequests: 15 } },
    );
    const stock = await getStockListingInfo(
      typeof stockCode === 'string' ? stockCode : '',
    );
    const end = resolveLastCompletedChinaDate(new Date());
    const start = shiftDateString(end, -210);
    const raw = await getResearchHistory(stock.code, stock.market, {
      beg: start.replaceAll('-', ''),
      end: end.replaceAll('-', ''),
    });
    const rows = raw.filter(
      (r) =>
        r.tradeDate >= start &&
        r.tradeDate <= end &&
        r.tradeDate >= stock.listingDate &&
        [r.open, r.high, r.low, r.close].every(
          (n) => Number.isFinite(n) && n > 0,
        ) &&
        r.high >= Math.max(r.open, r.close) &&
        r.low <= Math.min(r.open, r.close),
    );
    return NextResponse.json(
      Array.from(new Map(rows.map((r) => [r.tradeDate, r])).values())
        .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate))
        .slice(-90),
    );
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);
    return NextResponse.json(body, { status: statusCode });
  }
}
