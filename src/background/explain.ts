import { isSupportedPageUrl } from "../shared/forges";
import { sha256Hex } from "../core/hash";
import {
  OUTPUT_JSON_SCHEMA,
  RANKED_OUTPUT_JSON_SCHEMA,
  SCHEMA_NAME,
  synthesisSchemaFor,
} from "../ai/schema";
import { portMessageSchema, type PortMessage } from "../shared/messages";
import { consentFor, dialogScope } from "../shared/consent";
import { isBuiltin, originPattern } from "../shared/settings";
import { loadSettings, readKey, type Areas } from "../shared/storage";
import { log } from "../shared/log";
import { siteAllowed } from "./sites";
import { llmError, type LlmError } from "./errors";
import { callProvider } from "./llm";
import { withRetry } from "./retry";

export interface ExplainWorkerDeps {
  extensionId: string;
  areas: Areas;
  hasPermission: (pattern: string) => Promise<boolean>;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export type ExplainResult =
  { ok: true; result: unknown } | { ok: false; error: LlmError; detail?: string };

type ExplainMessage = Extract<PortMessage, { type: "explain" }>;

/** Answers one `explain` request. The worker, not the page, enforces consent and permission. */
export async function runExplain(
  message: ExplainMessage,
  signal: AbortSignal,
  deps: ExplainWorkerDeps,
  tabId?: number,
): Promise<ExplainResult> {
  const { settings } = await loadSettings(deps.areas);
  const provider = settings.providers.find((item) => item.id === message.providerId);
  if (provider === undefined) {
    return { ok: false, error: llmError("no_provider", { providerName: "", host: "" }) };
  }
  if (isBuiltin(provider)) {
    // The built-in model runs in the page, never here; refuse rather than send anywhere.
    return { ok: false, error: llmError("no_provider", { providerName: "", host: "" }) };
  }
  const host = new URL(provider.baseUrl).host;
  const context = { providerName: provider.name, host };
  // The owner approved a specific endpoint; if the provider was edited since, ask again.
  if ((await sha256Hex(provider.baseUrl)) !== message.endpoint) {
    return { ok: false, error: llmError("endpoint_changed", context) };
  }
  const consent = await consentFor(
    deps.areas,
    settings.privacy.consentMode,
    message.repo,
    dialogScope(tabId, message.dialogId),
  );
  if (consent.state !== "granted") {
    return { ok: false, error: llmError("no_consent", context) };
  }
  if (!(await deps.hasPermission(originPattern(provider.baseUrl)))) {
    return { ok: false, error: llmError("no_permission", context) };
  }
  const budgetChars = (settings.limits.maxInputTokensPerRequest + 2000) * 4;
  if (message.user.length > budgetChars) {
    return { ok: false, error: llmError("bad_request", { ...context, status: 413 }) };
  }
  const key = await readKey(deps.areas, provider);
  const result = await withRetry(
    () =>
      callProvider(
        provider,
        key,
        {
          system: message.system,
          user: message.user,
          schema: {
            name: SCHEMA_NAME,
            jsonSchema:
              message.synthesis !== undefined
                ? synthesisSchemaFor(message.synthesis)
                : message.ranked === true
                  ? RANKED_OUTPUT_JSON_SCHEMA
                  : OUTPUT_JSON_SCHEMA,
          },
        },
        {
          timeoutMs: settings.limits.requestTimeoutMs,
          signal,
          captureDetail: settings.explain.errorDetails,
          ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        },
      ),
    { signal, ...(deps.sleep === undefined ? {} : { sleep: deps.sleep }) },
  );
  if (result.ok) return { ok: true, result: result.value };
  return {
    ok: false,
    error: result.error,
    ...(result.detail === undefined ? {} : { detail: result.detail }),
  };
}

export interface PortLike {
  name: string;
  sender?:
    | {
        id?: string | undefined;
        url?: string | undefined;
        tab?: { id?: number | undefined } | undefined;
      }
    | undefined;
  postMessage(message: unknown): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

/**
 * Serves the `llm` port: `explain`, `cancel`, and `ping`. Only this extension's
 * content scripts on github.com are served; a disconnect cancels everything.
 */
export function attachLlmPort(port: PortLike, deps: ExplainWorkerDeps): void {
  if (port.name !== "llm") return;
  if (port.sender?.id !== deps.extensionId) return;
  if (!isSupportedPageUrl(port.sender.url)) return;
  const inFlight = new Map<string, AbortController>();
  port.onMessage.addListener((raw) => {
    const parsed = portMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === "ping") {
      port.postMessage({ type: "pong" });
    } else if (message.type === "cancel") {
      inFlight.get(message.requestId)?.abort();
    } else {
      const controller = new AbortController();
      inFlight.set(message.requestId, controller);
      // Checked on every request, so a site revoked after this page opened is cut off at once.
      void siteAllowed(port.sender?.url, deps.hasPermission)
        .then((allowed): Promise<ExplainResult> =>
          allowed
            ? runExplain(message, controller.signal, deps, port.sender?.tab?.id)
            : Promise.resolve({
                ok: false,
                error: llmError("site_not_allowed", { providerName: "", host: "" }),
              }),
        )
        .catch((): ExplainResult => {
          log("warn", "explain_failed");
          return { ok: false, error: llmError("network", { providerName: "", host: "" }) };
        })
        .then((result) => {
          inFlight.delete(message.requestId);
          if (!controller.signal.aborted) {
            port.postMessage({ requestId: message.requestId, ...result });
          }
        });
    }
  });
  port.onDisconnect.addListener(() => {
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
  });
}
