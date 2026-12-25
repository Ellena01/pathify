/**
 * Bounded HTTP primitives used at external service boundaries.
 *
 * A bare `fetch()` has no application-level deadline. On serverless runtimes a
 * stalled upstream can therefore consume the entire invocation budget. These
 * helpers combine an absolute deadline with an abort signal and always clean
 * up their timer/listeners.
 */

export class RequestTimeoutError extends Error {
  readonly code = 'ETIMEDOUT';
  readonly status = 0;

  constructor(label = 'External request') {
    super(`${label} timed out.`);
    this.name = 'RequestTimeoutError';
  }
}

export function createTimeoutFetch(
  timeoutMs: number,
  fetchImplementation: typeof fetch = fetch
): typeof fetch {
  return async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const controller = new AbortController();
    const upstreamSignal = init.signal;
    const onUpstreamAbort = () => controller.abort(upstreamSignal?.reason);

    if (upstreamSignal?.aborted) {
      controller.abort(upstreamSignal.reason);
    } else {
      upstreamSignal?.addEventListener('abort', onUpstreamAbort, { once: true });
    }

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new RequestTimeoutError());
    }, timeoutMs);

    try {
      return await fetchImplementation(input, { ...init, signal: controller.signal });
    } catch (error) {
      if (timedOut) throw new RequestTimeoutError();
      throw error;
    } finally {
      clearTimeout(timer);
      upstreamSignal?.removeEventListener('abort', onUpstreamAbort);
    }
  };
}

/** Bound the whole operation, not only the underlying socket request. */
export async function withTimeout<T>(
  operation: PromiseLike<T>,
  timeoutMs: number,
  label = 'Operation'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      Promise.resolve(operation),
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new RequestTimeoutError(label)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function isTimeoutError(error: unknown): boolean {
  return error instanceof RequestTimeoutError ||
    (error instanceof Error && (
      error.name === 'RequestTimeoutError' ||
      error.name === 'TimeoutError' ||
      error.name === 'AbortError' ||
      /timed?\s*out|timeout|aborted/i.test(error.message)
    ));
}

export function isTransientNetworkError(error: unknown): boolean {
  if (isTimeoutError(error)) return true;
  if (!error || typeof error !== 'object') return false;

  const candidate = error as { name?: unknown; message?: unknown; status?: unknown };
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  const status = typeof candidate.status === 'number' ? candidate.status : undefined;

  return candidate.name === 'AuthRetryableFetchError' ||
    status === 0 ||
    (typeof status === 'number' && status >= 500) ||
    /failed to fetch|fetch failed|network|econn|enotfound|eai_again|socket/i.test(message);
}
