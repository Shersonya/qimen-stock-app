/** @jest-environment node */

import { planBatchDiagnosisRequests } from '@/lib/batch-diagnosis-plan';

describe('batch diagnosis request planning', () => {
  it('deduplicates and chunks eleven stocks as 10 + 1', () => {
    const stockCodes = Array.from(
      { length: 11 },
      (_unused, index) => String(index + 1).padStart(6, '0'),
    );
    const plan = planBatchDiagnosisRequests([...stockCodes, stockCodes[0]!]);

    expect(plan.requestedCount).toBe(11);
    expect(plan.batches.map((batch) => batch.length)).toEqual([10, 1]);
    expect(plan.overflowCount).toBe(0);
  });

  it('reserves two route requests inside one rate-limit window', () => {
    const stockCodes = Array.from(
      { length: 101 },
      (_unused, index) => String(index + 1).padStart(6, '0'),
    );
    const plan = planBatchDiagnosisRequests(stockCodes);

    expect(plan.acceptedStockCodes).toHaveLength(100);
    expect(plan.batches).toHaveLength(10);
    expect(plan.batches.every((batch) => batch.length <= 10)).toBe(true);
    expect(plan.overflowCount).toBe(1);
  });
});
