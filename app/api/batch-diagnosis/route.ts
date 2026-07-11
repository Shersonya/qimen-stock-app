import { NextRequest, NextResponse } from 'next/server';

import {
  BATCH_DIAGNOSIS_RATE_LIMIT_REQUESTS,
  type BatchDiagnosisRequest,
  type PoolStockDiagnosis,
} from '@/lib/contracts/strategy';
import { toErrorResponse } from '@/lib/errors';
import { batchDiagnose } from '@/lib/services/batch-diagnosis';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<BatchDiagnosisRequest>(request, {
      maxBodyBytes: 32 * 1024,
      rateLimit: {
        scope: 'batch-diagnosis',
        maxRequests: BATCH_DIAGNOSIS_RATE_LIMIT_REQUESTS,
      },
    });

    const result = await batchDiagnose({
      stockCodes: payload.stockCodes ?? [],
      poolId: payload.poolId,
      patternConfigOverride: payload.patternConfigOverride,
    });

    return NextResponse.json<PoolStockDiagnosis[]>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
