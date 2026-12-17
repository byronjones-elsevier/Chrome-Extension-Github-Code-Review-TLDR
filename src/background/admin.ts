import {
  adminMessageSchema,
  pageMessageSchema,
  type AckResponse,
  type KeyStatusResponse,
  type ProviderSummary,
  type ProvidersResponse,
  type SettingsResponse,
  type TestResponse,
} from "../shared/messages";
import { originPattern, pageSettings, type Provider } from "../shared/settings";
import {
  deleteKey,
  keyStatus,
  loadSettings,
  readKey,
  storeKey,
  type Areas,
} from "../shared/storage";
import { llmError } from "./errors";
import { callProvider } from "./llm";

export interface SenderLike {
  id?: string | undefined;
  url?: string | undefined;
}

export interface AdminDeps {
  extensionId: string;
  optionsUrl: string;
  areas: Areas;
  hasPermission: (pattern: string) => Promise<boolean>;
  fetchImpl?: typeof fetch;
}

type Reply = SettingsResponse | ProvidersResponse | KeyStatusResponse | AckResponse | TestResponse;

const TEST_SYSTEM = "You are a connectivity check for a developer tool.";
const TEST_USER = "Reply with the single word OK.";
const TEST_TIMEOUT_MS = 30_000;

function summarize(provider: Provider): ProviderSummary {
  return {
    id: provider.id,
    name: provider.name,
    model: provider.model,
    host: new URL(provider.baseUrl).host,
  };
}

async function testConnection(deps: AdminDeps, providerId: string): Promise<TestResponse> {
  const { settings } = await loadSettings(deps.areas);
  const provider = settings.providers.find((item) => item.id === providerId);
  if (provider === undefined)
    return { ok: false, error: llmError("no_provider", { providerName: "", host: "" }) };
  const host = new URL(provider.baseUrl).host;
  const context = { providerName: provider.name, host };
  if (!(await deps.hasPermission(originPattern(provider.baseUrl)))) {
    return { ok: false, error: llmError("no_permission", context) };
  }
  const key = await readKey(deps.areas, provider);
  const timeoutMs = Math.min(settings.limits.requestTimeoutMs, TEST_TIMEOUT_MS);
  const result = await callProvider(
    provider,
    key,
    { system: TEST_SYSTEM, user: TEST_USER },
    { timeoutMs, ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }) },
  );
  return result.ok
    ? { ok: true, durationMs: result.durationMs }
    : { ok: false, error: result.error };
}

/**
 * Answers settings, provider, key, and test messages, or returns null when the
 * message is not ours. Page messages are served to this extension's content
 * scripts on github.com; admin messages only to the options page. No reply
 * contains a key (REQ-SEC-4).
 */
export function handleAdminMessage(
  message: unknown,
  sender: SenderLike,
  deps: AdminDeps,
): Promise<Reply> | null {
  if (sender.id !== deps.extensionId) return null;
  const page = pageMessageSchema.safeParse(message);
  if (page.success) {
    if (!(sender.url ?? "").startsWith("https://github.com/")) return null;
    if (page.data.type === "settings") {
      return loadSettings(deps.areas).then(({ settings }) => ({
        ok: true as const,
        settings: pageSettings(settings),
      }));
    }
    return loadSettings(deps.areas).then(({ settings }) => {
      const active = settings.providers.find((p) => p.id === settings.activeProviderId);
      return {
        ok: true as const,
        active: active === undefined ? null : summarize(active),
        all: settings.providers.map(summarize),
      };
    });
  }
  const admin = adminMessageSchema.safeParse(message);
  if (!admin.success) return null;
  if (sender.url !== deps.optionsUrl && !(sender.url ?? "").startsWith(`${deps.optionsUrl}#`)) {
    return null;
  }
  const data = admin.data;
  switch (data.type) {
    case "keyStatus":
      return keyStatus(deps.areas).then((status) => ({ ok: true as const, status }));
    case "setKey":
      return storeKey(deps.areas, data.providerId, data.persistence, data.key).then(() => ({
        ok: true as const,
      }));
    case "deleteKey":
      return deleteKey(deps.areas, data.providerId).then(() => ({ ok: true as const }));
    case "testConnection":
      return testConnection(deps, data.providerId);
  }
}
