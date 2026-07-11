/** @jest-environment node */

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/batch-diagnosis/route';
import { AppError } from '@/lib/errors';
import { planBatchDiagnosisRequests } from '@/lib/batch-diagnosis-plan';
import { batchDiagnose } from '@/lib/services/batch-diagnosis';
import { resetApiRateLimitsForTests } from '@/lib/utils/api-guard';

jest.mock('@/lib/services/batch-diagnosis');

const mockedBatchDiagnose = jest.mocked(batchDiagnose);

function createRequest(body: unknown) {
  return new NextRequest('http://localhost:3000/api/batch-diagnosis', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

describe('POST /api/batch-diagnosis', () => {
  beforeEach(() => {
    mockedBatchDiagnose.mockReset();
    resetApiRateLimitsForTests();
  });

  it('returns batch diagnosis results on success', async () => {
    mockedBatchDiagnose.mockResolvedValueOnce([
      {
        stockCode: '000001',
        stockName: '平安银行',
        diagnosisTime: '2026-03-21T10:00:00.000Z',
        rating: 'A',
        totalScore: 28,
        riskLevel: '中',
        action: 'WATCH',
        actionLabel: '观察',
        successProbability: 72,
        summary: '结构偏强',
      },
    ]);

    const response = await POST(createRequest({
      stockCodes: ['000001'],
      poolId: 'pool_1',
      patternConfigOverride: { thresholds: { S: 35 } },
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body[0].stockCode).toBe('000001');
    expect(body[0].stockName).toBe('平安银行');
    expect(mockedBatchDiagnose).toHaveBeenCalledWith({
      stockCodes: ['000001'],
      poolId: 'pool_1',
      patternConfigOverride: { thresholds: { S: 35 } },
    });
  });

  it('maps service errors into API responses', async () => {
    mockedBatchDiagnose.mockRejectedValueOnce(new AppError('API_ERROR', 500));

    const response = await POST(createRequest({ stockCodes: ['000001'] }));

    expect(response.status).toBe(500);
  });

  it('leaves enough route quota for a full planned run after two earlier requests', async () => {
    mockedBatchDiagnose.mockResolvedValue([]);
    const stockCodes = Array.from(
      { length: 100 },
      (_unused, index) => String(index + 1).padStart(6, '0'),
    );
    const plan = planBatchDiagnosisRequests(stockCodes);

    expect((await POST(createRequest({ stockCodes: ['600519'] }))).status).toBe(200);
    expect((await POST(createRequest({ stockCodes: ['000001'] }))).status).toBe(200);

    for (const batch of plan.batches) {
      const response = await POST(createRequest({ stockCodes: batch }));

      expect(response.status).toBe(200);
    }

    expect(plan.batches).toHaveLength(10);
    expect((await POST(createRequest({ stockCodes: ['300750'] }))).status).toBe(429);
  });
});
