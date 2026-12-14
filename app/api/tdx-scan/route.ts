import { NextRequest, NextResponse } from 'next/server';

import type { TdxScanRequest, TdxScanResponse } from '@/lib/contracts/strategy';
import { toErrorResponse } from '@/lib/errors';
import { scanTdxSignals } from '@/lib/services/tdx-scan';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<TdxScanRequest>(request, {
      rateLimit: { scope: 'tdx-scan', maxRequests: 6 },
    });

    const result = await scanTdxSignals({
      signalType: payload.signalType ?? 'both',
      requireMaUp: payload.requireMaUp,
      requireFiveLinesBull: payload.requireFiveLinesBull,
      requireRecentLimitUp30d: payload.requireRecentLimitUp30d,
      maxBiasRate: payload.maxBiasRate,
      minSignalStrength: payload.minSignalStrength,
      page: payload.page,
      pageSize: payload.pageSize,
    });

    return NextResponse.json<TdxScanResponse>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
