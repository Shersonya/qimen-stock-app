import { NextRequest, NextResponse } from 'next/server';

import type { DragonHeadMonitorRequest, DragonHeadMonitorResponse } from '@/lib/contracts/dragon-head';
import { toErrorResponse } from '@/lib/errors';
import { getDragonHeadMonitor } from '@/lib/services/dragon-head';
import { readGuardedJson } from '@/lib/utils/api-guard';
import { parseDragonHeadMode } from '@/lib/utils/dragon-head-mode';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<DragonHeadMonitorRequest>(request, {
      rateLimit: { scope: 'dragon-head-monitor', maxRequests: 12 },
    });

    const result = await getDragonHeadMonitor({
      mode: parseDragonHeadMode(payload.mode),
      dragonHeadConfigOverride: payload.dragonHeadConfigOverride,
    });

    return NextResponse.json<DragonHeadMonitorResponse>(result);
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
