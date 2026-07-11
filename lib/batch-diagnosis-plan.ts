import {
  MAX_BATCH_DIAGNOSIS_STOCKS,
  MAX_BATCH_DIAGNOSIS_STOCKS_PER_RUN,
} from '@/lib/contracts/strategy';

export function planBatchDiagnosisRequests(stockCodes: string[]) {
  const requestedStockCodes = Array.from(
    new Set(stockCodes.map((stockCode) => stockCode.trim()).filter(Boolean)),
  );
  const acceptedStockCodes = requestedStockCodes.slice(
    0,
    MAX_BATCH_DIAGNOSIS_STOCKS_PER_RUN,
  );
  const batches: string[][] = [];

  for (
    let offset = 0;
    offset < acceptedStockCodes.length;
    offset += MAX_BATCH_DIAGNOSIS_STOCKS
  ) {
    batches.push(
      acceptedStockCodes.slice(offset, offset + MAX_BATCH_DIAGNOSIS_STOCKS),
    );
  }

  return {
    requestedCount: requestedStockCodes.length,
    acceptedStockCodes,
    overflowCount: requestedStockCodes.length - acceptedStockCodes.length,
    batches,
  };
}
