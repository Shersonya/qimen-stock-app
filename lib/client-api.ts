import type { ChanlunKlineResponse } from '@/app/api/chanlun/kline/route';
import { buildDemoChanlunKline } from '@/lib/chanlun/demo-kline';
import {
  getDemoDragonHeadV2Snapshot,
  getDemoBacktestResponse,
  getDemoBatchDiagnosisResults,
  getDemoLimitUpResponse,
  getDemoMarketDashboardResponse,
  getDemoMarketScreenResponse,
  getDemoQimenResponse,
  getDemoTdxScanResponse,
  isDemoMode,
} from '@/lib/demo-fixtures';
import type { DragonHeadV2Snapshot } from '@/lib/contracts/dragon-head-v2';
import {
  ERROR_CODES,
  getErrorMessage,
  isApiErrorResponse,
  type ApiError,
  type BacktestApiSuccessResponse,
  type BacktestRequest,
  type MarketDashboardRequest,
  type MarketDashboardResponse,
  type MarketScreenRequest,
  type MarketScreenSuccessResponse,
  type QimenApiRequest,
  type QimenApiSuccessResponse,
} from '@/lib/contracts/qimen';
import type {
  BatchDiagnosisRequest,
  LimitUpFilterRequest,
  LimitUpFilterResponse,
  PoolStockDiagnosis,
  TdxScanRequest,
  TdxScanResponse,
} from '@/lib/contracts/strategy';

function createFallbackError(): ApiError {
  return {
    code: ERROR_CODES.API_ERROR,
    message: getErrorMessage(ERROR_CODES.API_ERROR),
  };
}

async function postJson<TResponse>(
  input: string,
  body: unknown,
): Promise<TResponse> {
  const response = await fetch(input, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  let payload: TResponse | { error: ApiError } | null = null;

  try {
    payload = (await response.json()) as TResponse | { error: ApiError };
  } catch {
    payload = null;
  }

  if (!payload || !response.ok || isApiErrorResponse(payload)) {
    throw (payload && isApiErrorResponse(payload) ? payload.error : createFallbackError());
  }

  return payload;
}

export async function requestQimenAnalysis(
  request: QimenApiRequest,
): Promise<QimenApiSuccessResponse> {
  if (isDemoMode()) {
    return getDemoQimenResponse(request.stockCode);
  }

  return postJson<QimenApiSuccessResponse>('/api/qimen', request);
}

export async function requestMarketScreen(
  request: MarketScreenRequest,
): Promise<MarketScreenSuccessResponse> {
  if (isDemoMode()) {
    return getDemoMarketScreenResponse();
  }

  return postJson<MarketScreenSuccessResponse>('/api/market-screen', request);
}

export async function requestBacktest(
  request: BacktestRequest,
): Promise<BacktestApiSuccessResponse> {
  if (isDemoMode()) {
    return getDemoBacktestResponse();
  }

  return postJson<BacktestApiSuccessResponse>('/api/backtest', request);
}

export async function requestMarketDashboard(
  request: MarketDashboardRequest,
): Promise<MarketDashboardResponse> {
  if (isDemoMode()) {
    return getDemoMarketDashboardResponse();
  }

  return postJson<MarketDashboardResponse>('/api/market-dashboard', request);
}

export async function requestTdxScan(
  request: TdxScanRequest,
): Promise<TdxScanResponse> {
  if (isDemoMode()) {
    return getDemoTdxScanResponse(request);
  }

  return postJson<TdxScanResponse>('/api/tdx-scan', request);
}

export async function requestLimitUp(
  request: LimitUpFilterRequest,
): Promise<LimitUpFilterResponse> {
  if (isDemoMode()) {
    return getDemoLimitUpResponse();
  }

  return postJson<LimitUpFilterResponse>('/api/limit-up', request);
}

export async function requestBatchDiagnosis(
  request: BatchDiagnosisRequest,
): Promise<PoolStockDiagnosis[]> {
  if (isDemoMode()) {
    const resultMap = new Map(
      getDemoBatchDiagnosisResults().map((item) => [item.stockCode, item]),
    );

    return request.stockCodes
      .map((stockCode) => resultMap.get(stockCode))
      .filter((item): item is PoolStockDiagnosis => Boolean(item));
  }

  return postJson<PoolStockDiagnosis[]>('/api/batch-diagnosis', request);
}

export function requestHistory(stockCode:string){
  return postJson<import('@/lib/services/stock-history').StockHistoryPoint[]>('/api/history',{stockCode});
}

export async function requestDragonHeadV2Snapshot(options?: {
  mode?: 'auto' | 'live' | 't1';
  refresh?: boolean;
}): Promise<DragonHeadV2Snapshot> {
  const mode = options?.mode ?? 'auto';
  if (isDemoMode()) {
    return getDemoDragonHeadV2Snapshot(mode);
  }

  const params = new URLSearchParams();
  if (mode !== 'auto') params.set('mode', mode);
  if (options?.refresh) params.set('refresh', '1');
  const query = params.toString();
  const response = await fetch(`/api/dragon-head/v2/snapshot${query ? `?${query}` : ''}`, {
    method: 'GET',
    cache: 'no-store',
  });

  let payload: DragonHeadV2Snapshot | { error: ApiError } | null = null;
  try {
    payload = (await response.json()) as DragonHeadV2Snapshot | { error: ApiError };
  } catch {
    payload = null;
  }

  if (!payload || !response.ok || isApiErrorResponse(payload)) {
    throw payload && isApiErrorResponse(payload) ? payload.error : createFallbackError();
  }

  return payload;
}

export async function requestChanlunKline(
  code: string,
  options?: { refresh?: boolean },
): Promise<ChanlunKlineResponse> {
  if (isDemoMode()) {
    return buildDemoChanlunKline(code);
  }

  const params = new URLSearchParams({ code });
  if (options?.refresh) params.set('refresh', '1');
  const response = await fetch(`/api/chanlun/kline?${params.toString()}`, {
    method: 'GET',
    cache: 'no-store',
  });

  let payload: ChanlunKlineResponse | { error: ApiError } | null = null;
  try {
    payload = (await response.json()) as ChanlunKlineResponse | { error: ApiError };
  } catch {
    payload = null;
  }

  if (!payload || !response.ok || isApiErrorResponse(payload)) {
    throw payload && isApiErrorResponse(payload) ? payload.error : createFallbackError();
  }

  return payload;
}
