/** @jest-environment node */

import { assertLiveLimitUpGenerationSource } from '@/lib/fallback-data/generation';
import { getBundledMarketScreenSnapshot } from '@/lib/fallback-data/market-screen';
import { getBundledLimitUpSnapshot } from '@/lib/fallback-data/limit-up';

describe('fallback snapshot generation provenance', () => {
  it('accepts only a live source', () => {
    expect(() =>
      assertLiveLimitUpGenerationSource({ meta: { source: 'live' } }),
    ).not.toThrow();
  });

  it('rejects bundled data so an old snapshot cannot receive a fresh timestamp', () => {
    expect(() =>
      assertLiveLimitUpGenerationSource({
        meta: {
          source: 'bundled_snapshot',
          generatedAt: '2025-01-01T00:00:00.000Z',
        },
      }),
    ).toThrow('拒绝用旧的内置快照重建');
  });

  it('persists live provenance on the generated market-screen snapshot', () => {
    expect(getBundledMarketScreenSnapshot().source).toBe('live');
    expect(getBundledLimitUpSnapshot().source).toBe('live');
  });
});
