import type { Provider } from "../shared/settings";
import { anthropicAdapter } from "./adapters/anthropic";
import { openAiAdapter } from "./adapters/openai-compatible";
import type { Adapter, LlmRequest } from "./adapters/types";
import { codeForStatus, llmError, type LlmError } from "./errors";

export type LlmResult =
  | { ok: true; value: unknown; durationMs: number }
  | { ok: false; error: LlmError; durationMs: number; retryAfterMs?: number };

export interface CallOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** Parses a `Retry-After` header (seconds or an HTTP date) to milliseconds, capped at 30 s. */
export function retryAfterMs(header: string | null, now: number = Date.now()): number | undefined {
  if (header === null || header.trim() === "") return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, 30_000) : undefined;
}

export function adapterFor(provider: Provider): Adapter {
  return provider.kind === "anthropic" ? anthropicAdapter : openAiAdapter;
}

/** Servers that rejected `json_schema` once are asked for a JSON object for the rest of the session. */
const jsonObjectProviders = new Set<string>();

export function resetJsonObjectMemory(): void {
  jsonObjectProviders.clear();
}

async function rejectsResponseFormat(response: Response): Promise<boolean> {
  if (response.status !== 400) return false;
  // A read that fails because of a timeout or cancel propagates to the caller's abort-aware catch.
  return (await response.text()).includes("response_format");
}

/**
 * Sends one request to a provider and maps every failure to a code (section 8).
 * The key goes only to the provider's own origin: credentials are omitted and
 * redirects are refused (REQ-PROV-5).
 */
export async function callProvider(
  provider: Provider,
  key: string | undefined,
  request: LlmRequest,
  options: CallOptions,
): Promise<LlmResult> {
  const started = Date.now();
  const host = new URL(provider.baseUrl).host;
  const context = { providerName: provider.name, host };
  const fail = (error: LlmError): LlmResult => ({
    ok: false,
    error,
    durationMs: Date.now() - started,
  });
  const adapter = adapterFor(provider);
  const doFetch = options.fetchImpl ?? fetch;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), options.timeoutMs);
  const signals = [timeout.signal, ...(options.signal === undefined ? [] : [options.signal])];
  const signal = AbortSignal.any(signals);

  const send = (current: LlmRequest): Promise<Response> => {
    const built = adapter.build(provider, key, current);
    return doFetch(built.url, {
      method: "POST",
      headers: built.headers,
      body: built.body,
      signal,
      credentials: "omit",
      redirect: "error",
    });
  };

  try {
    let current: LlmRequest =
      jsonObjectProviders.has(provider.id) && request.schema !== undefined
        ? { ...request, jsonObjectFallback: true }
        : request;
    let response = await send(current);
    if (
      provider.kind === "openai-compatible" &&
      request.schema !== undefined &&
      current.jsonObjectFallback !== true &&
      (await rejectsResponseFormat(response.clone()))
    ) {
      jsonObjectProviders.add(provider.id);
      current = { ...request, jsonObjectFallback: true };
      response = await send(current);
    }
    if (!response.ok) {
      const failed = fail(
        llmError(codeForStatus(response.status), { ...context, status: response.status }),
      );
      const wait = retryAfterMs(response.headers.get("retry-after"));
      return wait === undefined || failed.ok ? failed : { ...failed, retryAfterMs: wait };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      if (signal.aborted) throw new Error("aborted");
      return fail(llmError("bad_output", context));
    }
    const parsed = adapter.parse(json, current);
    if (!parsed.ok) return fail(llmError("bad_output", context));
    return { ok: true, value: parsed.value, durationMs: Date.now() - started };
  } catch {
    if (options.signal?.aborted === true) return fail(llmError("cancelled", context));
    if (timeout.signal.aborted) return fail(llmError("timeout", context));
    return fail(llmError("network", context));
  } finally {
    clearTimeout(timer);
  }
}
