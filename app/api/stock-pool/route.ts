import { NextRequest, NextResponse } from 'next/server';

import { ERROR_CODES } from '@/lib/contracts/qimen';
import type { PoolSnapshot, StockPool } from '@/lib/contracts/strategy';
import { AppError, toErrorResponse } from '@/lib/errors';
import {
  normalizePoolSnapshot,
  normalizePoolStocks,
  normalizeStockPool,
} from '@/lib/services/stock-pool';
import { readGuardedJson } from '@/lib/utils/api-guard';

export const runtime = 'nodejs';

const STATEFUL_ACTIONS = new Set([
  'create',
  'add',
  'remove',
  'delete',
  'list',
  'get',
  'snapshot',
  'cleanup',
  'set-active',
]);

type StockPoolRouteRequest = {
  action?: string;
  json?: unknown;
  pool?: unknown;
  snapshot?: unknown;
  stocks?: unknown;
};

function parseJsonValue(value: unknown) {
  if (typeof value !== 'string') {
    return value;
  }

  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '股票池 JSON 格式无效。');
  }
}

function validatePool(body: StockPoolRouteRequest): StockPool {
  const candidate = parseJsonValue(body.json ?? body.pool);
  const pool = normalizeStockPool(candidate);

  if (!pool) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '股票池内容无效。');
  }

  return pool;
}

function validateSnapshot(body: StockPoolRouteRequest): PoolSnapshot {
  const candidate = parseJsonValue(body.json ?? body.snapshot);
  const snapshot = normalizePoolSnapshot(candidate);

  if (!snapshot) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '股票池快照内容无效。');
  }

  return snapshot;
}

export async function POST(request: NextRequest) {
  try {
    const payload = await readGuardedJson<StockPoolRouteRequest>(request, {
      rateLimit: {
        scope: 'stock-pool-validation',
        maxRequests: 60,
      },
    });

    if (payload.action === 'validate-pool' || payload.action === 'import') {
      return NextResponse.json({
        action: 'validate-pool',
        persistence: 'browser_local_storage',
        pool: validatePool(payload),
      });
    }

    if (payload.action === 'validate-snapshot') {
      return NextResponse.json({
        action: 'validate-snapshot',
        persistence: 'browser_local_storage',
        snapshot: validateSnapshot(payload),
      });
    }

    if (payload.action === 'normalize-stocks') {
      return NextResponse.json({
        action: 'normalize-stocks',
        persistence: 'browser_local_storage',
        stocks: normalizePoolStocks(payload.stocks),
      });
    }

    if (payload.action && STATEFUL_ACTIONS.has(payload.action)) {
      throw new AppError(
        ERROR_CODES.API_ERROR,
        410,
        '股票池仅保存在当前浏览器；服务端接口不提供共享或持久化状态。',
      );
    }

    throw new AppError(ERROR_CODES.API_ERROR, 400, '不支持的股票池操作。');
  } catch (error) {
    const { statusCode, body } = toErrorResponse(error);

    return NextResponse.json(body, { status: statusCode });
  }
}
