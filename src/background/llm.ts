import type { Provider } from "../shared/settings";
import { anthropicAdapter } from "./adapters/anthropic";
import { openAiAdapter } from "./adapters/openai-compatible";
import type { Adapter, LlmRequest } from "./adapters/types";
import { codeForStatus, llmError, type LlmError } from "./errors";

/** How a reply was asked for: the server's own schema mode, JSON mode, or the prompt alone. */
export type OutputFormat = "json_schema" | "json_object" | "prompt";

export type LlmResult =
  | { ok: true; value: unknown; durationMs: number; format: OutputFormat }
  | {
      ok: false;
      error: LlmError;
      durationMs: number;
      retryAfterMs?: number;
      /** The call and the reply as text, only when `captureDetail` was asked for. */
      detail?: string;
    };

export interface CallOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Keep the request and reply as text on a failure (Test connection only; never sent to a page). */
  captureDetail?: boolean;
}

const DETAIL_BODY_LIMIT = 4000;
/** A request that carries code can be long; the start shows its shape. */
const DETAIL_REQUEST_LIMIT = 8000;

/**
 * The call and the reply for a person debugging a provider. The key is replaced
 * wherever it appears, in the headers or echoed back in the reply.
 */
function describeCall(
  built: { url: string; headers: Record<string, string>; body: string } | undefined,
  key: string | undefined,
  reply: string,
): string {
  const hide = (text: string): string =>
    key === undefined || key.length < 6 ? text : text.split(key).join("***");
  if (built === undefined) return reply;
  const headers = Object.entries(built.headers)
    .map(([name, value]) =>
      /^(authorization|x-api-key|api-key)$/i.test(name) ? `${name}: ***` : `${name}: ${value}`,
    )
    .join("\n");
  const body =
    built.body.length > DETAIL_REQUEST_LIMIT
      ? `${built.body.slice(0, DETAIL_REQUEST_LIMIT)}\n[${built.body.length - DETAIL_REQUEST_LIMIT} more characters not shown]`
      : built.body;
  return hide(`POST ${built.url}\n${headers}\n\n${body}\n\n--- reply ---\n${reply}`);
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

/**
 * Servers that rejected `json_schema` are asked for a JSON object, and servers
 * that rejected that too get no `response_format` at all (the schema stays in the
 * prompt), for the rest of the session.
 */
const formatMemory = new Map<string, "json_object" | "prompt">();

/** Forgets the remembered step for one provider so the next request starts at `json_schema`. */
export function forgetFormat(providerId: string): void {
  formatMemory.delete(providerId);
  paramMemory.delete(providerId);
}

export function resetJsonObjectMemory(): void {
  formatMemory.clear();
  paramMemory.clear();
}

async function rejectionText(response: Response): Promise<string> {
  if (response.status !== 400 && response.status !== 422) return "";
  // A read that fails because of a timeout or cancel propagates to the caller's abort-aware catch.
  return (await response.text()).toLowerCase();
}

function namesResponseFormat(text: string): boolean {
  return ["response_format", "json_schema", "json_object", "response format"].some((word) =>
    text.includes(word),
  );
}

/**
 * Newer OpenAI models refuse `max_tokens` (they want `max_completion_tokens`) and
 * reasoning models refuse a `temperature`. Each is dropped or renamed once, and
 * remembered for the session, the way the response format is.
 */
interface ParamTweaks {
  completionTokens?: boolean;
  omitTemperature?: boolean;
}
const paramMemory = new Map<string, ParamTweaks>();

/**
 * Some providers answer "out of credit" with the same status as a rate limit
 * (OpenAI sends 429 with `insufficient_quota`) or with a 400 or 402 (Anthropic's
 * low credit balance). Retrying cannot help, so it is told apart by the body.
 */
async function outOfQuota(response: Response): Promise<boolean> {
  if (![400, 402, 429].includes(response.status)) return false;
  try {
    const text = (await response.text()).slice(0, 4000).toLowerCase();
    return [
      "insufficient_quota",
      "exceeded your current quota",
      "credit balance is too low",
      "billing_hard_limit",
    ].some((word) => text.includes(word));
  } catch {
    return false;
  }
}

function withFormat(
  request: LlmRequest,
  level: "json_schema" | "json_object" | "prompt",
): LlmRequest {
  if (level === "json_object") return { ...request, jsonObjectFallback: true };
  return level === "prompt" ? { ...request, promptOnly: true } : request;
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

  let lastBuilt: { url: string; headers: Record<string, string>; body: string } | undefined;
  const detailFor = async (reply: Response | string): Promise<{ detail?: string }> => {
    if (options.captureDetail !== true) return {};
    const text =
      typeof reply === "string"
        ? reply
        : `HTTP ${reply.status}\n${(await reply.text().catch(() => "")).slice(0, DETAIL_BODY_LIMIT)}`;
    return { detail: describeCall(lastBuilt, key, text) };
  };

  const send = (current: LlmRequest): Promise<Response> => {
    const built = adapter.build(provider, key, current);
    lastBuilt = built;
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
    let level: "json_schema" | "json_object" | "prompt" =
      request.schema === undefined
        ? "json_schema"
        : (formatMemory.get(provider.id) ?? "json_schema");
    const tweaks: ParamTweaks = { ...paramMemory.get(provider.id) };
    let current: LlmRequest = { ...withFormat(request, level), ...tweaks };
    let response = await send(current);
    while (provider.kind === "openai-compatible") {
      const text = await rejectionText(response.clone());
      if (text === "") break;
      if (request.schema !== undefined && level !== "prompt" && namesResponseFormat(text)) {
        level = level === "json_schema" ? "json_object" : "prompt";
        formatMemory.set(provider.id, level);
      } else if (tweaks.completionTokens !== true && text.includes("max_tokens")) {
        tweaks.completionTokens = true;
      } else if (tweaks.omitTemperature !== true && text.includes("temperature")) {
        tweaks.omitTemperature = true;
      } else break;
      paramMemory.set(provider.id, { ...tweaks });
      current = { ...withFormat(request, level), ...tweaks };
      response = await send(current);
    }
    if (!response.ok) {
      const code = (await outOfQuota(response.clone())) ? "quota" : codeForStatus(response.status);
      const failed = {
        ...fail(llmError(code, { ...context, status: response.status })),
        ...(await detailFor(response.clone())),
      };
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
    if (!parsed.ok) {
      return {
        ...fail(llmError("bad_output", context)),
        ...(await detailFor(
          `HTTP ${response.status}\n${JSON.stringify(json).slice(0, DETAIL_BODY_LIMIT)}`,
        )),
      };
    }
    return { ok: true, value: parsed.value, durationMs: Date.now() - started, format: level };
  } catch {
    if (options.signal?.aborted === true) return fail(llmError("cancelled", context));
    const none = await detailFor("No reply was received.");
    if (timeout.signal.aborted) return { ...fail(llmError("timeout", context)), ...none };
    return { ...fail(llmError("network", context)), ...none };
  } finally {
    clearTimeout(timer);
  }
}
