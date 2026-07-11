import { NextRequest, NextResponse } from 'next/server';

import type {
  DragonHeadCandidatesRequest,
  DragonHeadCandidatesResponse,
} from '@/lib/contracts/dragon-head';
import { toErrorResponse } from '@/lib/errors';
import { getDragonHeadCandidates } from '@/lib/services/dragon-head';
import { readGuardedJson } from '@/lib/utils/api-guard';
import { parseDragonHeadMode } from '@/lib/utils/dragon-head-mode';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<DragonHeadCandidatesRequest>(request, {
      rateLimit: { scope: 'dragon-head-candidates', maxRequests: 12 },
    });

    const result = await getDragonHeadCandidates({
      mode: parseDragonHeadMode(payload.mode),
      dragonHeadConfigOverride: payload.dragonHeadConfigOverride,
    });

    return NextResponse.json<DragonHeadCandidatesResponse>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
