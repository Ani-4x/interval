import { env } from "../config/env";
import { describeError, HttpError, isTransientError } from "../sources/adapters";

export class RetryError extends Error {
  constructor(
    readonly cause: unknown,
    readonly attempts: number,
    message: string,
  ) {
    super(message);
    this.name = "RetryError";
  }
}

export interface RetryOptions {
  /** Extra attempts after the first (default INGEST_RETRIES). */
  retries?: number;
  baseMs?: number;
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (info: { attempt: number; waitMs: number; error: string }) => void;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn`, retrying transient failures (timeouts, network errors, HTTP 408/425/429/5xx) with exponential
 * backoff and jitter. A server-provided Retry-After is honoured; if it asks for longer than `maxWaitMs`
 * the call gives up instead of stalling the run. Permanent failures are never retried.
 */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<{ value: T; attempts: number }> {
  const retries = opts.retries ?? env.INGEST_RETRIES;
  const baseMs = opts.baseMs ?? env.INGEST_RETRY_BASE_MS;
  const maxWaitMs = opts.maxWaitMs ?? env.INGEST_RETRY_MAX_WAIT_MS;
  const wait = opts.sleep ?? sleep;
  for (let attempt = 1; ; attempt++) {
    try {
      return { value: await fn(), attempts: attempt };
    } catch (err) {
      const message = describeError(err);
      if (!isTransientError(err)) throw new RetryError(err, attempt, message);
      if (attempt > retries) throw new RetryError(err, attempt, `${message} (gave up after ${attempt} attempts)`);
      const retryAfter = err instanceof HttpError ? err.retryAfterMs : null;
      const backoff = Math.round(baseMs * 2 ** (attempt - 1) * (0.8 + Math.random() * 0.4));
      const waitMs = retryAfter ?? backoff;
      if (waitMs > maxWaitMs) {
        throw new RetryError(err, attempt, `${message} (server asked to wait ${Math.ceil(waitMs / 1000)}s; not retried)`);
      }
      opts.onRetry?.({ attempt, waitMs, error: message });
      await wait(waitMs);
    }
  }
}
