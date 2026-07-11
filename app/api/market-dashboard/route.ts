import { NextRequest, NextResponse } from 'next/server';

import type {
  MarketDashboardRequest,
  MarketDashboardResponse,
} from '@/lib/contracts/qimen';
import { toErrorResponse } from '@/lib/errors';
import { getMarketDashboard } from '@/lib/services/market-dashboard';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<MarketDashboardRequest>(request, {
      rateLimit: { scope: 'market-dashboard', maxRequests: 12 },
    });

    const result = await getMarketDashboard(payload);

    return NextResponse.json<MarketDashboardResponse>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
