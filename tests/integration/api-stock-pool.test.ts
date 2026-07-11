/** @jest-environment node */

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/stock-pool/route';

function createRequest(body: unknown) {
  return new NextRequest('http://localhost:3000/api/stock-pool', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

describe('POST /api/stock-pool', () => {
  it('normalizes imported pools without creating server-side state', async () => {
    const response = await POST(
      createRequest({
        action: 'validate-pool',
        json: JSON.stringify({
          id: 'pool_imported',
          name: ' 导入池 ',
          createdAt: '2026-03-19T08:00:00.000Z',
          updatedAt: '2026-03-19T08:30:00.000Z',
          stocks: [
            {
              stockCode: '000625',
              stockName: ' 长安汽车 ',
              market: 'SH',
              addReason: 'limit_up',
              addDate: '2026-03-19',
            },
          ],
        }),
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      action: 'validate-pool',
      persistence: 'browser_local_storage',
      pool: {
        id: 'pool_imported',
        name: '导入池',
        stocks: [
          {
            stockCode: '000625',
            stockName: '长安汽车',
            market: 'SZ',
            addReason: 'limit_up',
          },
        ],
      },
    });
  });

  it('normalizes stock arrays as a stateless validation service', async () => {
    const response = await POST(
      createRequest({
        action: 'normalize-stocks',
        stocks: [
          {
            stockCode: '300750',
            stockName: '宁德时代',
            market: 'SH',
            addReason: 'manual',
            addDate: '2026-03-21',
          },
          { stockCode: 'invalid' },
        ],
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.stocks).toEqual([
      expect.objectContaining({ stockCode: '300750', market: 'CYB' }),
    ]);
  });

  it('drops out-of-range imported analysis while preserving valid boundary values', async () => {
    const diagnosisBase = {
      diagnosisTime: '2026-03-21T10:00:00.000Z',
      rating: 'S',
      riskLevel: '低',
      action: 'WATCH',
      actionLabel: '结构观察',
      summary: '仅用于边界测试',
    };
    const reviewBase = {
      missingFactors: [],
      reviewFlags: [],
      manualStatus: 'pending',
    };
    const response = await POST(
      createRequest({
        action: 'normalize-stocks',
        stocks: [
          {
            stockCode: '000001',
            stockName: '非法边界',
            addDate: '2026-03-21',
            diagnosisResult: {
              ...diagnosisBase,
              totalScore: 999,
              successProbability: 999,
            },
            dragonHeadReview: {
              ...reviewBase,
              strengthScore: 999,
              confidence: 999,
            },
          },
          {
            stockCode: '600519',
            stockName: '合法边界',
            addDate: '2026-03-21',
            diagnosisResult: {
              ...diagnosisBase,
              totalScore: 50,
              successProbability: 85,
            },
            dragonHeadReview: {
              ...reviewBase,
              strengthScore: 100,
              confidence: 1,
            },
          },
        ],
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.stocks[0]).not.toHaveProperty('diagnosisResult');
    expect(body.stocks[0]).not.toHaveProperty('dragonHeadReview');
    expect(body.stocks[1]).toMatchObject({
      diagnosisResult: { totalScore: 50, successProbability: 85 },
      dragonHeadReview: { strengthScore: 100, confidence: 1 },
    });
  });

  it('keeps the legacy import alias stateless while returning normalized data', async () => {
    const response = await POST(createRequest({
      action: 'import',
      pool: {
        id: 'pool_alias',
        name: '别名导入池',
        createdAt: '2026-03-19T08:00:00.000Z',
        updatedAt: '2026-03-19T08:30:00.000Z',
        stocks: [],
      },
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      action: 'validate-pool',
      persistence: 'browser_local_storage',
      pool: { id: 'pool_alias', name: '别名导入池' },
    });
  });

  it('validates and normalizes browser snapshot exports without persisting them', async () => {
    const response = await POST(createRequest({
      action: 'validate-snapshot',
      snapshot: {
        snapshotId: 'snapshot_1',
        poolId: 'pool_1',
        timestamp: '2026-03-21T10:00:00.000Z',
        stockCount: 99,
        stocks: [
          {
            stockCode: '600519',
            stockName: '贵州茅台',
            market: 'SZ',
            addReason: 'manual',
            addDate: '2026-03-21',
          },
        ],
      },
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      action: 'validate-snapshot',
      persistence: 'browser_local_storage',
      snapshot: {
        snapshotId: 'snapshot_1',
        stockCount: 1,
        stocks: [{ stockCode: '600519', market: 'SH' }],
      },
    });
  });

  it('rejects legacy stateful actions to prevent cross-user process state', async () => {
    const response = await POST(createRequest({ action: 'create', name: '共享池' }));
    const body = await response.json();

    expect(response.status).toBe(410);
    expect(body.error.message).toContain('仅保存在当前浏览器');
  });

  it('rejects unsupported actions', async () => {
    const response = await POST(createRequest({ action: 'unknown' }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error.code).toBe('API_ERROR');
  });
});
