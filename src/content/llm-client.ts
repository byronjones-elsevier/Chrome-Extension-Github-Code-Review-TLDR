import type { ExplainReply } from "../ai/orchestrator";
import type { SynthesisMode } from "../ai/schema";

const PING_MS = 20_000;

export interface LlmClient {
  explain(
    request: { system: string; user: string; ranked?: boolean; synthesis?: SynthesisMode },
    signal: AbortSignal,
  ): Promise<ExplainReply>;
  close(): void;
}

const unreachable: ExplainReply = {
  ok: false,
  error: {
    code: "extension_reloaded",
    message: "The extension was reloaded. Refresh this page and try again.",
  },
};

/**
 * Talks to the worker over one long-lived `llm` port (section 3.5). While a
 * request is in flight a ping every 20 s keeps the worker alive. A cancel
 * resolves the request at once and tells the worker to abort it.
 */
export function createLlmClient(
  providerId: string,
  endpoint: string,
  repo: string,
  dialogId: string,
): LlmClient {
  let port: chrome.runtime.Port | null = null;
  const waiting = new Map<string, (reply: ExplainReply) => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let counter = 0;

  const settleAll = (reply: ExplainReply): void => {
    for (const resolve of waiting.values()) resolve(reply);
    waiting.clear();
  };
  const stopPing = (): void => {
    if (timer !== undefined && waiting.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  function connect(): chrome.runtime.Port | null {
    if (port !== null) return port;
    try {
      const next = chrome.runtime.connect({ name: "llm" });
      next.onMessage.addListener((message: unknown) => {
        const reply = message as { requestId?: string; ok?: boolean };
        if (typeof reply.requestId !== "string") return;
        const resolve = waiting.get(reply.requestId);
        if (resolve === undefined) return;
        waiting.delete(reply.requestId);
        resolve(reply as unknown as ExplainReply);
        stopPing();
      });
      next.onDisconnect.addListener(() => {
        port = null;
        settleAll(unreachable);
        stopPing();
      });
      port = next;
    } catch {
      port = null;
    }
    return port;
  }

  return {
    explain(request, signal) {
      const active = connect();
      if (active === null) return Promise.resolve(unreachable);
      const requestId = `r${Date.now().toString(36)}${(counter++).toString(36)}`;
      return new Promise<ExplainReply>((resolve) => {
        const cancel = (): void => {
          if (!waiting.delete(requestId)) return;
          try {
            active.postMessage({ type: "cancel", requestId });
          } catch {
            // The port is gone; nothing is left to cancel.
          }
          resolve({ ok: false, error: { code: "cancelled", message: "Cancelled." } });
          stopPing();
        };
        waiting.set(requestId, resolve);
        if (signal.aborted) {
          cancel();
          return;
        }
        signal.addEventListener("abort", cancel, { once: true });
        timer ??= setInterval(() => {
          try {
            active.postMessage({ type: "ping" });
          } catch {
            // A broken port is reported by onDisconnect.
          }
        }, PING_MS);
        try {
          active.postMessage({
            type: "explain",
            requestId,
            providerId,
            endpoint,
            dialogId,
            repo,
            system: request.system,
            user: request.user,
            schemaName: "report_explanations",
            ...(request.ranked === true ? { ranked: true } : {}),
            ...(request.synthesis === undefined ? {} : { synthesis: request.synthesis }),
          });
        } catch {
          waiting.delete(requestId);
          resolve(unreachable);
        }
      });
    },
    close() {
      port?.disconnect();
      port = null;
      settleAll({ ok: false, error: { code: "cancelled", message: "Cancelled." } });
      stopPing();
    },
  };
}
