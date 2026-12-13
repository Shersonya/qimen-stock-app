import { NextRequest, NextResponse } from 'next/server';

import type {
  MarketScreenRequest,
  MarketScreenSuccessResponse,
} from '@/lib/contracts/qimen';
import { toErrorResponse } from '@/lib/errors';
import { marketClock } from '@/lib/services/market-dashboard';
import { screenMarketStocks } from '@/lib/services/market-screen';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<MarketScreenRequest>(request, {
      rateLimit: { scope: 'market-screen', maxRequests: 10 },
    });

    const result = await screenMarketStocks({
      filters: payload.filters,
      marketSignal: payload.marketSignal?.hasBAboveGE===true
        ? { hasBAboveGE:marketClock(payload.patternConfigOverride).hasBAboveGE } : payload.marketSignal,
      minRating: payload.minRating,
      onlyEligible: payload.onlyEligible,
      page: payload.page,
      pageSize: payload.pageSize,
      patternConfigOverride: payload.patternConfigOverride,
      riskConfigOverride: payload.riskConfigOverride,
    });

    return NextResponse.json<MarketScreenSuccessResponse>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
