/** @jest-environment node */

import { NextRequest } from 'next/server';

import {
  API_RATE_LIMIT_BUCKET_CAP,
  getApiRateLimitBucketCountForTests,
  readGuardedJson,
  resetApiRateLimitsForTests,
} from '@/lib/utils/api-guard';

function createRequest(body: string, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/test', {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
  });
}

describe('API request guard', () => {
  beforeEach(() => {
    resetApiRateLimitsForTests();
  });

  it('parses object payloads within the configured byte limit', async () => {
    await expect(
      readGuardedJson(createRequest('{"stockCode":"600519"}'), {
        maxBodyBytes: 128,
      }),
    ).resolves.toEqual({ stockCode: '600519' });
  });

  it('rejects arrays, malformed JSON, and oversized bodies', async () => {
    await expect(readGuardedJson(createRequest('[]'))).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(readGuardedJson(createRequest('{broken'))).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      readGuardedJson(createRequest(JSON.stringify({ value: 'x'.repeat(100) })), {
        maxBodyBytes: 32,
      }),
    ).rejects.toMatchObject({ statusCode: 413 });
  });

  it('limits repeated requests by endpoint scope and client address', async () => {
    const options = {
      rateLimit: {
        scope: 'expensive-scan',
        maxRequests: 2,
        windowMs: 60_000,
      },
    };

    await readGuardedJson(createRequest('{}', { 'x-forwarded-for': '203.0.113.10' }), options);
    await readGuardedJson(createRequest('{}', { 'x-forwarded-for': '203.0.113.10' }), options);

    await expect(
      readGuardedJson(createRequest('{}', { 'x-forwarded-for': '203.0.113.10' }), options),
    ).rejects.toMatchObject({ statusCode: 429 });
    await expect(
      readGuardedJson(createRequest('{}', { 'x-forwarded-for': '203.0.113.11' }), options),
    ).resolves.toEqual({});
  });

  it('caps spoofable client buckets so the in-memory limiter cannot grow without bound', async () => {
    const options = {
      rateLimit: {
        scope: 'bucket-cap',
        maxRequests: 1,
        windowMs: 60_000,
      },
    };

    for (let index = 0; index < API_RATE_LIMIT_BUCKET_CAP + 8; index += 1) {
      await readGuardedJson(
        createRequest('{}', { 'x-forwarded-for': `client-${index}` }),
        options,
      );
    }

    expect(getApiRateLimitBucketCountForTests()).toBeLessThanOrEqual(
      API_RATE_LIMIT_BUCKET_CAP,
    );
  });

  it('cancels a chunked request as soon as the streamed byte limit is crossed', async () => {
    let pulls = 0;
    let canceled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(1_024));

        if (pulls >= 100) {
          controller.close();
        }
      },
      cancel() {
        canceled = true;
      },
    });
    const request = {
      body,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: jest.fn(),
    } as unknown as NextRequest;

    await expect(
      readGuardedJson(request, { maxBodyBytes: 32 }),
    ).rejects.toMatchObject({ statusCode: 413 });
    expect(canceled).toBe(true);
    expect(pulls).toBeLessThan(100);
    expect(request.text).not.toHaveBeenCalled();
  });

  it('still reports 413 when transport cancellation itself rejects', async () => {
    const reader = {
      read: jest.fn().mockResolvedValue({
        done: false,
        value: new Uint8Array(64),
      }),
      cancel: jest.fn().mockRejectedValue(new Error('transport closed')),
      releaseLock: jest.fn(),
    };
    const request = {
      body: { getReader: () => reader },
      headers: new Headers({ 'content-type': 'application/json' }),
    } as unknown as NextRequest;

    await expect(
      readGuardedJson(request, { maxBodyBytes: 32 }),
    ).rejects.toMatchObject({ statusCode: 413 });
    expect(reader.cancel).toHaveBeenCalled();
    expect(reader.releaseLock).toHaveBeenCalled();
  });
});
