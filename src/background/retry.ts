import type { LlmResult } from "./llm";

/** Backoff before each retry: 1 s, 2 s, 4 s (section 3.3). */
export const BACKOFF_MS = [1000, 2000, 4000] as const;

export interface RetryOptions {
  signal: AbortSignal;
  /** Waits for `ms`; rejects when the signal aborts. Replaceable in tests. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export function sleepFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("aborted"));
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error("aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Calls `attempt` and retries rate-limit and server errors up to three times,
 * honoring `Retry-After`. Other results, and a cancel, return at once.
 */
export async function withRetry(
  attempt: () => Promise<LlmResult>,
  options: RetryOptions,
): Promise<LlmResult> {
  const sleep = options.sleep ?? sleepFor;
  let result = await attempt();
  for (const backoff of BACKOFF_MS) {
    if (result.ok) return result;
    const retryable = result.error.code === "rate_limit" || result.error.code === "server";
    if (!retryable || options.signal.aborted) return result;
    try {
      await sleep(result.retryAfterMs ?? backoff, options.signal);
    } catch {
      return result;
    }
    result = await attempt();
  }
  return result;
}
