import type { NextRequest } from 'next/server';

import { ERROR_CODES } from '@/lib/contracts/qimen';
import { AppError } from '@/lib/errors';

const DEFAULT_MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_WINDOW_MS = 60_000;
const RATE_LIMIT_CLEANUP_INTERVAL_MS = 60_000;
const RATE_LIMIT_CLIENT_KEY_MAX_LENGTH = 128;
export const API_RATE_LIMIT_BUCKET_CAP = 2_048;

type RateLimitOptions = {
  scope: string;
  maxRequests: number;
  windowMs?: number;
};

type RequestGuardOptions = {
  maxBodyBytes?: number;
  rateLimit?: RateLimitOptions;
};

type RateLimitBucket = {
  count: number;
  resetAt: number;
};

const rateLimitBuckets = new Map<string, RateLimitBucket>();
let lastRateLimitCleanupAt = 0;

function getHeader(request: NextRequest, name: string) {
  return request.headers?.get?.(name) ?? null;
}

function getClientKey(request: NextRequest) {
  const forwardedFor = getHeader(request, 'x-forwarded-for')
    ?.split(',')[0]
    ?.trim();

  const candidate = (
    forwardedFor ||
    getHeader(request, 'x-real-ip') ||
    getHeader(request, 'cf-connecting-ip') ||
    'anonymous'
  );

  return candidate.trim().slice(0, RATE_LIMIT_CLIENT_KEY_MAX_LENGTH) || 'anonymous';
}

function pruneRateLimitBuckets(now: number) {
  if (
    rateLimitBuckets.size < API_RATE_LIMIT_BUCKET_CAP &&
    now - lastRateLimitCleanupAt < RATE_LIMIT_CLEANUP_INTERVAL_MS
  ) {
    return;
  }

  for (const [key, bucket] of rateLimitBuckets) {
    if (now >= bucket.resetAt) {
      rateLimitBuckets.delete(key);
    }
  }

  while (rateLimitBuckets.size >= API_RATE_LIMIT_BUCKET_CAP) {
    const oldestKey = rateLimitBuckets.keys().next().value as string | undefined;
    if (!oldestKey) {
      break;
    }
    rateLimitBuckets.delete(oldestKey);
  }

  lastRateLimitCleanupAt = now;
}

function enforceRateLimit(request: NextRequest, options: RateLimitOptions) {
  const now = Date.now();
  pruneRateLimitBuckets(now);
  const windowMs = Math.max(1_000, Math.floor(options.windowMs ?? DEFAULT_WINDOW_MS));
  const maxRequests = Math.max(1, Math.floor(options.maxRequests));
  const key = `${options.scope}:${getClientKey(request)}`;
  const current = rateLimitBuckets.get(key);

  if (!current || now >= current.resetAt) {
    rateLimitBuckets.set(key, {
      count: 1,
      resetAt: now + windowMs,
    });
    return;
  }

  if (current.count >= maxRequests) {
    throw new AppError(
      ERROR_CODES.API_ERROR,
      429,
      '请求过于频繁，请稍后重试。',
    );
  }

  current.count += 1;
}

function assertObjectPayload(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError(ERROR_CODES.API_ERROR, 400, '请求体必须是 JSON 对象。');
  }
}

async function readBodyWithinLimit(request: NextRequest, maxBodyBytes: number) {
  const body = request.body;

  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    let rawBody = '';

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        totalBytes += value.byteLength;
        if (totalBytes > maxBodyBytes) {
          try {
            await reader.cancel('请求体过大。');
          } catch {
            // Cancellation is best-effort; a broken transport must not change
            // the public oversized-body response into a generic parse error.
          }
          throw new AppError(ERROR_CODES.API_ERROR, 413, '请求体过大。');
        }

        rawBody += decoder.decode(value, { stream: true });
      }

      return rawBody + decoder.decode();
    } finally {
      reader.releaseLock();
    }
  }

  const rawBody = typeof request.text === 'function' ? await request.text() : '';
  if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) {
    throw new AppError(ERROR_CODES.API_ERROR, 413, '请求体过大。');
  }

  return rawBody;
}

export async function readGuardedJson<T extends Record<string, unknown>>(
  request: NextRequest,
  options: RequestGuardOptions = {},
): Promise<Partial<T>> {
  if (options.rateLimit) {
    enforceRateLimit(request, options.rateLimit);
  }

  const maxBodyBytes = Math.max(1, Math.floor(options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES));
  const contentLength = Number(getHeader(request, 'content-length'));

  if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
    throw new AppError(ERROR_CODES.API_ERROR, 413, '请求体过大。');
  }

  try {
    const rawBody = await readBodyWithinLimit(request, maxBodyBytes);
    const payload = rawBody.trim() ? (JSON.parse(rawBody) as unknown) : {};
    assertObjectPayload(payload);
    return payload as Partial<T>;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(ERROR_CODES.API_ERROR, 400, '请求体必须是有效 JSON。');
  }
}

export function resetApiRateLimitsForTests() {
  rateLimitBuckets.clear();
  lastRateLimitCleanupAt = 0;
}

export function getApiRateLimitBucketCountForTests() {
  return rateLimitBuckets.size;
}
