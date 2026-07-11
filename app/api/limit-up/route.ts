import { NextRequest, NextResponse } from 'next/server';

import type {
  LimitUpFilterRequest,
  LimitUpFilterResponse,
} from '@/lib/contracts/strategy';
import { toErrorResponse } from '@/lib/errors';
import { filterLimitUpStocks } from '@/lib/services/limit-up';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<LimitUpFilterRequest>(request, {
      rateLimit: { scope: 'limit-up', maxRequests: 10 },
    });

    const result = await filterLimitUpStocks({
      lookbackDays: payload.lookbackDays,
      minLimitUpCount: payload.minLimitUpCount,
      excludeST: payload.excludeST,
      excludeKechuang: payload.excludeKechuang,
      excludeNewStock: payload.excludeNewStock,
      sortBy: payload.sortBy,
      sortOrder: payload.sortOrder,
      page: payload.page,
      pageSize: payload.pageSize,
    });

    return NextResponse.json<LimitUpFilterResponse>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
