import { NextRequest, NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/errors';
import { getDragonHeadV2Snapshot } from '@/lib/services/dragon-head-v2-provider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseMode(raw: string | null): 'auto' | 'live' | 't1' {
  if (raw === 't1' || raw === 'live') {
    return raw;
  }
  return 'auto';
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const refresh = searchParams.get('refresh') === '1';
    const mode = parseMode(searchParams.get('mode'));

    const snapshot = await getDragonHeadV2Snapshot({ mode, refresh });

    return NextResponse.json(snapshot, {
      headers: {
        'Cache-Control': refresh
          ? 'no-store'
          : 'public, s-maxage=30, stale-while-revalidate=60',
      },
    });
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);
    return NextResponse.json(body, { status: statusCode });
  }
}
