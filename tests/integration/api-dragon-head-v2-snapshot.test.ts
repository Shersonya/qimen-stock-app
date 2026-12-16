/** @jest-environment node */

import { NextRequest } from 'next/server';

import { GET } from '@/app/api/dragon-head/v2/snapshot/route';
import { getDemoDragonHeadV2Snapshot } from '@/lib/demo-fixtures';
import { getDragonHeadV2Snapshot } from '@/lib/services/dragon-head-v2-provider';

jest.mock('@/lib/services/dragon-head-v2-provider');

const mockedGetDragonHeadV2Snapshot = jest.mocked(getDragonHeadV2Snapshot);

describe('GET /api/dragon-head/v2/snapshot', () => {
  beforeEach(() => {
    mockedGetDragonHeadV2Snapshot.mockReset();
  });

  it('returns snapshot payload with s-maxage caching by default', async () => {
    const demo = getDemoDragonHeadV2Snapshot('auto');
    mockedGetDragonHeadV2Snapshot.mockResolvedValueOnce(demo);

    const request = new NextRequest('http://localhost:3000/api/dragon-head/v2/snapshot');
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('s-maxage=30');
    expect(mockedGetDragonHeadV2Snapshot).toHaveBeenCalledWith({
      mode: 'auto',
      refresh: false,
    });
    expect(body.version).toBe('v2');
    expect(body.degraded).toBe(false);
    expect(body.sentiment.temp).toBe(demo.sentiment.temp);
  });

  it('forwards mode=t1 and refresh=1 with no-store header', async () => {
    const demoT1 = getDemoDragonHeadV2Snapshot('t1');
    mockedGetDragonHeadV2Snapshot.mockResolvedValueOnce(demoT1);

    const request = new NextRequest(
      'http://localhost:3000/api/dragon-head/v2/snapshot?mode=t1&refresh=1',
    );
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockedGetDragonHeadV2Snapshot).toHaveBeenCalledWith({
      mode: 't1',
      refresh: true,
    });
    expect(body.snapshotMode).toBe('t1_frozen');
  });

  it('returns structured error payload if provider throws', async () => {
    mockedGetDragonHeadV2Snapshot.mockRejectedValueOnce(new Error('all_sources_down'));

    const request = new NextRequest('http://localhost:3000/api/dragon-head/v2/snapshot');
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBeDefined();
  });
});
