import { getDemoDragonHeadV2Snapshot } from '@/lib/demo-fixtures';
import {
  cleanupExpiredData,
  createPool,
  deletePool,
  exportPool,
  getActivePool,
  getAllPools,
  getAutoSyncDragonPoolEnabled,
  getSnapshots,
  importPool,
  normalizePoolStock,
  removeFromPool,
  saveSnapshot,
  setActivePool,
  setAutoSyncDragonPoolEnabled,
  syncDragonHeadChanlunToPool,
  addToPool,
} from '@/lib/services/stock-pool';

describe('stock-pool service', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-03-21T10:00:00+08:00'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates, activates, adds, removes and snapshots pools in localStorage', () => {
    const stock = normalizePoolStock({
      stockCode: '300750',
      stockName: '宁德时代 ',
      market: 'SH',
      addReason: 'tdx_signal',
      addDate: '2026-03-20',
      addSource: ' 美阳阳 ',
      tdxSignalType: 'meiYangYang',
    });

    expect(stock).toMatchObject({
      stockCode: '300750',
      stockName: '宁德时代',
      market: 'CYB',
      addReason: 'tdx_signal',
      addDate: '2026-03-20',
      addSource: '美阳阳',
      tdxSignalType: 'meiYangYang',
    });

    const pool = createPool(' 核心观察池 ', [stock!]);

    expect(pool.id).toBe('pool_20260321_100000');
    expect(getAllPools()).toHaveLength(1);
    expect(getActivePool()?.id).toBe(pool.id);

    const updatedPool = addToPool(pool.id, [
      {
        stockCode: '002594',
        stockName: '比亚迪',
        market: 'SZ',
        addReason: 'manual',
        addDate: '2026-03-21',
      },
    ]);

    expect(updatedPool?.stocks.map((item) => item.stockCode)).toEqual([
      '300750',
      '002594',
    ]);

    const removedPool = removeFromPool(pool.id, ['300750'], 'stop_loss');

    expect(removedPool?.stocks.map((item) => item.stockCode)).toEqual(['002594']);
    expect(removedPool?.removedStocks).toEqual([
      expect.objectContaining({
        stockCode: '300750',
        stockName: '宁德时代',
        removeDate: '2026-03-21',
        removeReason: 'stop_loss',
        stock: expect.objectContaining({
          stockCode: '300750',
          addReason: 'tdx_signal',
        }),
      }),
    ]);

    const snapshot = saveSnapshot(pool.id);

    expect(snapshot).toMatchObject({
      poolId: pool.id,
      snapshotId: 'snapshot_20260321_100000',
      stockCount: 1,
    });
    expect(getSnapshots(pool.id)).toHaveLength(1);
    expect(exportPool(pool.id)).toContain('"name": "核心观察池"');
  });

  it('imports, switches and deletes pools while keeping the active id in sync', () => {
    const imported = importPool(
      JSON.stringify({
        id: 'pool_imported',
        name: ' 导入池 ',
        createdAt: '2026-03-19T08:00:00.000Z',
        updatedAt: '2026-03-19T08:30:00.000Z',
        stocks: [
          {
            stockCode: '000625',
            stockName: ' 长安汽车 ',
            market: 'SZ',
            addReason: 'limit_up',
            addDate: '2026-03-19',
            limitUpCount: 2,
            dragonHeadReview: {
              strengthScore: 88,
              confidence: 0.66,
              missingFactors: ['sealRatio'],
              reviewFlags: ['需人工复核盘口'],
              manualStatus: 'confirmed',
              manualNote: '龙虎榜已核对',
              reviewedAt: '2026-03-19T09:30:00.000Z',
            },
          },
        ],
        removedStocks: [
          {
            stockCode: '300418',
            stockName: '昆仑万维',
            removeDate: '2026-03-20',
            removeReason: 'manual',
          },
        ],
      }),
    );

    expect(imported.id).toBe('pool_imported');
    expect(imported.stocks[0]?.dragonHeadReview).toMatchObject({
      strengthScore: 88,
      confidence: 0.66,
      missingFactors: ['sealRatio'],
      reviewFlags: ['需人工复核盘口'],
      manualStatus: 'confirmed',
      manualNote: '龙虎榜已核对',
    });
    expect(exportPool(imported.id)).toContain('"manualStatus": "confirmed"');
    expect(getActivePool()?.id).toBe('pool_imported');

    const nextPool = createPool('第二个池', []);
    expect(setActivePool(nextPool.id)?.id).toBe(nextPool.id);
    expect(deletePool(nextPool.id)).toBe(true);
    expect(getActivePool()?.id).toBe('pool_imported');
  });

  it('cleans up expired snapshots', () => {
    const pool = createPool('快照池', []);

    saveSnapshot(pool.id);

    jest.setSystemTime(new Date('2026-05-25T10:00:00+08:00'));
    cleanupExpiredData();

    expect(getSnapshots(pool.id)).toHaveLength(0);
  });

  it('auto-syncs Dragon-Head x Chanlun picks with strict deduplication, in-place metadata refresh, and toggle pause', () => {
    expect(getAutoSyncDragonPoolEnabled()).toBe(true);

    const snapshot = getDemoDragonHeadV2Snapshot('t1');

    // First auto-sync creates pool and inserts qualified leaders with Chanlun graft metadata
    const first = syncDragonHeadChanlunToPool(snapshot);
    expect(first.synced).toBe(true);
    expect(first.addedCount).toBeGreaterThan(0);
    expect(first.addedCount).toBeLessThanOrEqual(10);
    expect(first.pool?.stocks.some((s) => s.addReason === 'dragon_chanlun_auto')).toBe(true);
    expect(first.pool?.stocks.some((s) => s.addedAsOf === snapshot.asOf)).toBe(true);
    expect(first.pool?.stocks.some((s) => Boolean(s.chanlunGraft?.pivotStopPx))).toBe(true);

    const countAfterFirst = first.pool!.stocks.length;
    const firstCode = first.pool!.stocks[0]!.stockCode;

    // Second sync with updated chanlunGraft updates metadata in place without duplicating rows
    const updatedSnapshot = {
      ...snapshot,
      finalPool: snapshot.finalPool.map((item) =>
        item.code === firstCode && item.chanlunGraft
          ? {
              ...item,
              chanlunGraft: {
                ...item.chanlunGraft,
                pivotStopPx: 99.88,
                trendDefensePx: 95.5,
                summaryTag: '三买(3b)·刷新',
              },
            }
          : item,
      ),
      prePool: snapshot.prePool.map((item) =>
        item.code === firstCode && item.chanlunGraft
          ? {
              ...item,
              chanlunGraft: {
                ...item.chanlunGraft,
                pivotStopPx: 99.88,
                trendDefensePx: 95.5,
                summaryTag: '三买(3b)·刷新',
              },
            }
          : item,
      ),
    };

    const second = syncDragonHeadChanlunToPool(updatedSnapshot);
    expect(second.synced).toBe(true);
    expect(second.addedCount).toBe(0);
    expect(second.updatedCount).toBe(countAfterFirst);
    expect(second.pool?.stocks).toHaveLength(countAfterFirst);
    const refreshed = second.pool?.stocks.find((s) => s.stockCode === firstCode);
    expect(refreshed?.chanlunGraft?.pivotStopPx).toBe(99.88);
    expect(refreshed?.chanlunGraft?.summaryTag).toBe('三买(3b)·刷新');

    // Toggle pause skips automatic sync when respectPreference is true
    setAutoSyncDragonPoolEnabled(false);
    expect(getAutoSyncDragonPoolEnabled()).toBe(false);
    const skipped = syncDragonHeadChanlunToPool(updatedSnapshot, { respectPreference: true });
    expect(skipped.synced).toBe(false);
    expect(skipped.skippedReason).toBe('disabled');

    // Manual force sync works even when auto-sync is paused
    const forced = syncDragonHeadChanlunToPool(updatedSnapshot, {
      force: true,
      respectPreference: false,
    });
    expect(forced.synced).toBe(true);
    expect(forced.pool?.stocks).toHaveLength(countAfterFirst);
  });

  it('preserves existing manual entries, diagnosis results, and review notes while enriching chanlunGraft in place', () => {
    const snapshot = getDemoDragonHeadV2Snapshot('t1');
    const target = snapshot.prePool[0]!;

    createPool('人工主池', [
      {
        stockCode: target.code,
        stockName: target.name,
        market: target.market,
        addReason: 'manual',
        addDate: '2026-03-10',
        addSource: '人工自选',
        dragonHeadReview: {
          strengthScore: 80,
          confidence: 0.9,
          missingFactors: [],
          reviewFlags: [],
          manualStatus: 'confirmed',
          manualNote: '保留人工备注',
        },
        diagnosisResult: {
          stockCode: target.code,
          stockName: target.name,
          diagnosisTime: '2026-03-20T08:00:00.000Z',
          rating: 'S',
          totalScore: 44,
          riskLevel: '低',
          action: 'BUY',
          actionLabel: '买入',
          successProbability: 82,
          summary: '保留既有奇门诊断',
        },
      },
    ]);

    const result = syncDragonHeadChanlunToPool(snapshot);
    expect(result.synced).toBe(true);

    const existing = result.pool?.stocks.find((s) => s.stockCode === target.code);
    expect(existing?.addReason).toBe('manual');
    expect(existing?.addSource).toBe('人工自选');
    expect(existing?.dragonHeadReview?.manualStatus).toBe('confirmed');
    expect(existing?.dragonHeadReview?.manualNote).toBe('保留人工备注');
    expect(existing?.diagnosisResult?.rating).toBe('S');
    expect(existing?.chanlunGraft?.summaryTag).toBe(target.chanlunGraft?.summaryTag);
    expect(
      result.pool?.stocks.filter((s) => s.stockCode === target.code),
    ).toHaveLength(1);
  });
});
