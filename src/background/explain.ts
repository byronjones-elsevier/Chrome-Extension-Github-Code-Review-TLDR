import { OUTPUT_JSON_SCHEMA, SCHEMA_NAME } from "../ai/schema";
import { portMessageSchema, type PortMessage } from "../shared/messages";
import { originPattern } from "../shared/settings";
import { loadSettings, readKey, type Areas } from "../shared/storage";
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

export type ExplainResult = { ok: true; result: unknown } | { ok: false; error: LlmError };

type ExplainMessage = Extract<PortMessage, { type: "explain" }>;

/**
 * Until the consent prompt exists, code is sent only when the owner chose
 * "Always allow" in settings; "ask" and "deny" both block (REQ-SEC-1).
 */
function consentError(
  mode: "ask" | "allow" | "deny",
  context: { providerName: string; host: string },
): LlmError | null {
  if (mode === "allow") return null;
  if (mode === "ask") {
    return {
      code: "no_consent",
      message:
        'Explanations send code to your provider. Choose "Always allow" under Privacy in settings to turn them on.',
    };
  }
  return llmError("no_consent", context);
}

/** Answers one `explain` request. The worker, not the page, enforces consent and permission. */
export async function runExplain(
  message: ExplainMessage,
  signal: AbortSignal,
  deps: ExplainWorkerDeps,
): Promise<ExplainResult> {
  const { settings } = await loadSettings(deps.areas);
  const provider = settings.providers.find((item) => item.id === message.providerId);
  if (provider === undefined) {
    return { ok: false, error: llmError("no_provider", { providerName: "", host: "" }) };
  }
  const host = new URL(provider.baseUrl).host;
  const context = { providerName: provider.name, host };
  const blocked = consentError(settings.privacy.consentMode, context);
  if (blocked !== null) return { ok: false, error: blocked };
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
          schema: { name: SCHEMA_NAME, jsonSchema: OUTPUT_JSON_SCHEMA },
        },
        {
          timeoutMs: settings.limits.requestTimeoutMs,
          signal,
          ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        },
      ),
    { signal, ...(deps.sleep === undefined ? {} : { sleep: deps.sleep }) },
  );
  return result.ok ? { ok: true, result: result.value } : { ok: false, error: result.error };
}

export interface PortLike {
  name: string;
  sender?: { id?: string | undefined; url?: string | undefined } | undefined;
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
  if (!(port.sender.url ?? "").startsWith("https://github.com/")) return;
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
      void runExplain(message, controller.signal, deps)
        .catch((): ExplainResult => ({
          ok: false,
          error: llmError("network", { providerName: "", host: "" }),
        }))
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
