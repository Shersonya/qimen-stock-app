export const DEFAULT_UPSTREAM_TIMEOUT_MS = 8_000;

type ResponseBodyMethod = 'arrayBuffer' | 'blob' | 'formData' | 'json' | 'text';

function bindBodyCleanup(response: Response, cleanup: () => void) {
  const methods: ResponseBodyMethod[] = [
    'arrayBuffer',
    'blob',
    'formData',
    'json',
    'text',
  ];

  for (const method of methods) {
    const original = response[method].bind(response) as (...args: never[]) => Promise<unknown>;

    Object.defineProperty(response, method, {
      configurable: true,
      value: async (...args: never[]) => {
        try {
          return await original(...args);
        } finally {
          cleanup();
        }
      },
      writable: true,
    });
  }

  return response;
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
) {
  const controller = new AbortController();
  const normalizedTimeout = Math.max(1, Math.floor(timeoutMs));
  const forwardAbort = () => controller.abort(init.signal?.reason);
  const timeout = setTimeout(() => {
    controller.abort(new Error(`upstream_timeout_${normalizedTimeout}ms`));
    init.signal?.removeEventListener('abort', forwardAbort);
  }, normalizedTimeout);
  (timeout as ReturnType<typeof setTimeout> & { unref?: () => void }).unref?.();

  if (init.signal) {
    if (init.signal.aborted) {
      forwardAbort();
    } else {
      init.signal.addEventListener('abort', forwardAbort, { once: true });
    }
  }

  const cleanup = () => {
    clearTimeout(timeout);
    init.signal?.removeEventListener('abort', forwardAbort);
  };

  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });

    if (!response.body) {
      cleanup();
      return response;
    }

    return bindBodyCleanup(response, cleanup);
  } catch (error) {
    cleanup();
    throw error;
  }
}
