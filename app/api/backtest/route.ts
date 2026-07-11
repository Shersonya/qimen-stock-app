import { NextRequest, NextResponse } from 'next/server';

import type {
  BacktestApiSuccessResponse,
  BacktestRequest,
} from '@/lib/contracts/qimen';
import { toErrorResponse } from '@/lib/errors';
import { runMarketScreenBacktest } from '@/lib/services/backtest';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<BacktestRequest>(request, {
      maxBodyBytes: 256 * 1024,
      rateLimit: { scope: 'backtest', maxRequests: 6 },
    });

    const result = await runMarketScreenBacktest({
      items: payload.items ?? [],
      lookbackDays: payload.lookbackDays,
      strategyLabel: payload.strategyLabel,
      patternConfigOverride: payload.patternConfigOverride,
      riskConfigOverride: payload.riskConfigOverride,
    });

    return NextResponse.json<BacktestApiSuccessResponse>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
