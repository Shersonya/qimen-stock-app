/** @jest-environment node */
import { gzipSync } from 'node:zlib';
import packaged from '@/data/market-v2.json';
import {
  dailyNotice,
  decodeDaily,
  dailySnapshot,
  dailyPacket,
} from '@/lib/services/snapshot';
import { getResearchHistory } from '@/lib/services/backtest';
import { scanTdxSignals } from '@/lib/services/tdx-scan';

jest.unmock('@/lib/services/snapshot');

describe('published market close', () => {
  const sample = decodeDaily(packaged.body);
  it('keeps an internally consistent trading day and rejects incomplete editions', () => {
    expect(sample.market.length).toBeGreaterThanOrEqual(4500);
    expect(dailyNotice(sample)).toContain(sample.asOf);
    expect(sample.scan.processedHistoryCount).toBeGreaterThan(
      sample.market.length * 0.8,
    );
    const corrupt = {
      ...sample,
      market: [sample.market[1], ...sample.market.slice(1)],
    };
    expect(() =>
      decodeDaily(gzipSync(JSON.stringify(corrupt)).toString('base64')),
    ).toThrow();
    expect(() => decodeDaily('')).toThrow();
  });
  it('serves the validated edition and reviewed bars offline', async () => {
    jest.useFakeTimers().setSystemTime(new Date(sample.generatedAt));
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(Error('offline'));
    try {
      expect((await dailySnapshot())?.asOf).toBe(sample.asOf);
      const bars = await getResearchHistory('600519', 'SH', {
        end: sample.asOf.replaceAll('-', ''),
      });
      expect(bars.at(-1)?.tradeDate).toBe(sample.asOf);
      expect(spy).not.toHaveBeenCalled();
      jest.setSystemTime(Date.parse(sample.generatedAt) + 86_400_000);
      expect((await dailyPacket()).body).toEqual(packaged.body);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
      jest.useRealTimers();
    }
  });

  it('filters daily snapshot TDX scans by recent limit-up close', async () => {
    jest.useFakeTimers().setSystemTime(new Date(sample.generatedAt));
    try {
      const all = await scanTdxSignals({
        signalType: 'both',
        requireRecentLimitUp30d: false,
        page: 1,
        pageSize: 10,
      });
      const limitUpOnly = await scanTdxSignals({
        signalType: 'both',
        requireRecentLimitUp30d: true,
        page: 1,
        pageSize: 10,
      });

      expect(all.total).toBeGreaterThan(limitUpOnly.total);
      expect(limitUpOnly.total).toBeGreaterThan(0);
      expect(limitUpOnly.items.length).toBeGreaterThan(0);
      expect(
        limitUpOnly.items.every(
          (item) => (item.recentLimitUpCount30d ?? 0) > 0 && Boolean(item.lastLimitUpDate30d),
        ),
      ).toBe(true);
      expect(limitUpOnly.meta.notice).toContain('涨停');
    } finally {
      jest.useRealTimers();
    }
  });
});
