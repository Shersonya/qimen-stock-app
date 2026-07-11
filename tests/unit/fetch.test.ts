/** @jest-environment node */

import { fetchWithTimeout } from '@/lib/utils/fetch';

describe('fetchWithTimeout', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('returns successful upstream responses and forwards request options', async () => {
    const response = new Response('{"ok":true}', { status: 200 });
    const mockedFetch = jest.fn().mockResolvedValue(response);
    global.fetch = mockedFetch;

    await expect(
      fetchWithTimeout('https://example.test/data', { headers: { accept: 'application/json' } }),
    ).resolves.toBe(response);
    expect(mockedFetch).toHaveBeenCalledWith(
      'https://example.test/data',
      expect.objectContaining({
        headers: { accept: 'application/json' },
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('aborts a stalled upstream request after the configured deadline', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
          once: true,
        });
      });
    }) as typeof fetch;

    const request = fetchWithTimeout('https://example.test/stalled', {}, 250);
    const rejection = expect(request).rejects.toThrow('upstream_timeout_250ms');
    await jest.advanceTimersByTimeAsync(250);

    await rejection;
  });

  it('forwards an existing caller abort signal', async () => {
    const caller = new AbortController();
    global.fetch = jest.fn((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('caller_aborted')), {
          once: true,
        });
      });
    }) as typeof fetch;

    const request = fetchWithTimeout('https://example.test/cancelled', {
      signal: caller.signal,
    });
    caller.abort();

    await expect(request).rejects.toThrow('caller_aborted');
  });

  it('keeps the timeout active while the response body is still streaming', async () => {
    global.fetch = jest.fn((_input, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const timer = setTimeout(() => {
            controller.enqueue(new TextEncoder().encode('late'));
            controller.close();
          }, 80);

          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            controller.error(init.signal?.reason);
          }, { once: true });
        },
      });

      return Promise.resolve(new Response(body));
    }) as typeof fetch;

    const response = await fetchWithTimeout(
      'https://example.test/slow-body',
      {},
      10,
    );

    await expect(response.text()).rejects.toThrow('upstream_timeout_10ms');
  });
});
