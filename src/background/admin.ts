import { isSupportedPageUrl } from "../shared/forges";
import { siteAllowed } from "./sites";
import { sha256Hex } from "../core/hash";
import {
  adminMessageSchema,
  pageMessageSchema,
  type AckResponse,
  type CacheGetResponse,
  type ConsentListResponse,
  type ConsentStatusResponse,
  type KeyStatusResponse,
  type ProviderSummary,
  type ProvidersResponse,
  type SettingsResponse,
  type StructuredCheck,
  type TestResponse,
} from "../shared/messages";
import {
  consentFor,
  dialogScope,
  endOnce,
  grantOnce,
  loadRepoConsent,
  removeRepoConsent,
  setRepoConsent,
} from "../shared/consent";
import { pageSettings } from "../shared/page-settings";
import { hostOf, isBuiltin, originPattern, type Provider } from "../shared/settings";
import {
  deleteKey,
  keyStatus,
  loadSettings,
  readKey,
  saveSettings,
  storeKey,
  type Areas,
} from "../shared/storage";
import type { ExplanationCache } from "./cache";
import { llmError } from "./errors";
import { callProvider, forgetFormat } from "./llm";

export interface SenderLike {
  id?: string | undefined;
  url?: string | undefined;
  tab?: { id?: number | undefined } | undefined;
}

export interface AdminDeps {
  extensionId: string;
  optionsUrl: string;
  areas: Areas;
  hasPermission: (pattern: string) => Promise<boolean>;
  /** Whether `storage.local` is restricted to trusted contexts; persistent keys are refused otherwise. */
  storageRestricted: () => Promise<boolean>;
  cache: ExplanationCache;
  fetchImpl?: typeof fetch;
}

type Reply =
  | ConsentListResponse
  | ConsentStatusResponse
  | CacheGetResponse
  | SettingsResponse
  | ProvidersResponse
  | KeyStatusResponse
  | AckResponse
  | TestResponse;

const FAILURES: Record<string, string> = {
  no_provider: "That provider no longer exists.",
  storage_unrestricted:
    'This browser cannot keep saved keys away from web pages. Turn off "Remember API key on this device" to keep the key for this session only.',
  storage: "The extension could not save that. Try again.",
  site_not_allowed:
    "The extension is no longer allowed on this site. Reload the page, or allow it in the extension's settings.",
};

function failure(code: string): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message: FAILURES[code] ?? FAILURES["storage"] ?? "" } };
}

/** Turns a rejected handler into a structured reply that carries no detail from the failure. */
export function failureReply(): Reply {
  return failure("storage");
}

const TEST_SYSTEM = "You are a connectivity check for a developer tool.";
const TEST_USER = "Reply with the single word OK.";
const TEST_TIMEOUT_MS = 30_000;
const PROBE_SCHEMA = {
  name: "connection_check",
  jsonSchema: {
    type: "object",
    properties: { status: { type: "string", enum: ["ok"] } },
    required: ["status"],
    additionalProperties: false,
  },
};

async function summarize(provider: Provider): Promise<ProviderSummary> {
  return {
    id: provider.id,
    kind: provider.kind,
    maxOutputTokens: provider.maxOutputTokens,
    name: provider.name,
    model: provider.model,
    host: hostOf(provider),
    endpoint: await sha256Hex(provider.baseUrl === "" ? provider.kind : provider.baseUrl),
  };
}

async function testConnection(deps: AdminDeps, providerId: string): Promise<TestResponse> {
  const { settings } = await loadSettings(deps.areas);
  const provider = settings.providers.find((item) => item.id === providerId);
  if (provider === undefined)
    return { ok: false, error: llmError("no_provider", { providerName: "", host: "" }) };
  if (isBuiltin(provider)) {
    // The model only runs in a window; the options page tests it there.
    return { ok: false, error: llmError("no_provider", { providerName: "", host: "" }) };
  }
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
    {
      timeoutMs,
      captureDetail: true,
      ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    },
  );
  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      ...(result.detail === undefined ? {} : { detail: result.detail }),
    };
  }
  return {
    ok: true,
    durationMs: result.durationMs,
    structured: await probeStructured(deps, provider, key, timeoutMs),
  };
}

/**
 * Asks for a small JSON reply the way explanations do, from the first format
 * down, so the result names the format this server will be used with.
 */
async function probeStructured(
  deps: AdminDeps,
  provider: Provider,
  key: string | undefined,
  timeoutMs: number,
): Promise<StructuredCheck> {
  forgetFormat(provider.id);
  const result = await callProvider(
    provider,
    key,
    {
      system: TEST_SYSTEM,
      user: 'Reply with a JSON object {"status":"ok"}.',
      schema: PROBE_SCHEMA,
    },
    {
      timeoutMs,
      captureDetail: true,
      ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    },
  );
  if (!result.ok) {
    return {
      ok: false,
      message:
        result.error.code === "bad_output"
          ? "The server replied, but not with JSON the extension can read. Explanations will probably fail with this model."
          : result.error.message,
      ...(result.detail === undefined ? {} : { detail: result.detail }),
    };
  }
  const value = result.value;
  // Matches PROBE_SCHEMA exactly: one key, `status`, equal to "ok".
  const valid =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    (value as { status?: unknown }).status === "ok";
  return valid
    ? { ok: true, format: result.format }
    : {
        ok: false,
        message:
          "The server replied with JSON that did not match the requested shape. Explanations may fail with this model.",
      };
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
  if (page.success && isSupportedPageUrl(sender.url)) {
    // A page on an optional site is served only while its permission is held.
    return siteAllowed(sender.url, deps.hasPermission).then((allowed) =>
      allowed ? (answer(message, sender, deps) ?? failure("storage")) : failure("site_not_allowed"),
    );
  }
  return answer(message, sender, deps);
}

function answer(message: unknown, sender: SenderLike, deps: AdminDeps): Promise<Reply> | null {
  if (sender.id !== deps.extensionId) return null;
  const page = pageMessageSchema.safeParse(message);
  if (page.success) {
    if (!isSupportedPageUrl(sender.url)) return null;
    if (page.data.type === "settings") {
      return loadSettings(deps.areas).then(({ settings }) => ({
        ok: true as const,
        settings: pageSettings(settings),
      }));
    }
    if (page.data.type === "consentStatus") {
      const { repo, dialogId } = page.data;
      const scope = dialogScope(sender.tab?.id, dialogId);
      return loadSettings(deps.areas)
        .then(({ settings }) => consentFor(deps.areas, settings.privacy.consentMode, repo, scope))
        .then(
          (state) => ({ ok: true as const, ...state }),
          () => failure("storage"),
        );
    }
    if (page.data.type === "setConsent") {
      const { repo, decision, dialogId } = page.data;
      const scope = dialogScope(sender.tab?.id, dialogId);
      if (decision === "once" && scope === null) return Promise.resolve(failure("storage"));
      const apply =
        decision === "once" && scope !== null
          ? grantOnce(deps.areas, scope, repo)
          : setRepoConsent(deps.areas, repo, "allow");
      return apply.then(
        () => ({ ok: true as const }),
        () => failure("storage"),
      );
    }
    if (page.data.type === "endConsent") {
      const scope = dialogScope(sender.tab?.id, page.data.dialogId);
      if (scope === null) return Promise.resolve({ ok: true as const });
      return endOnce(deps.areas, scope, page.data.repo).then(
        () => ({ ok: true as const }),
        () => failure("storage"),
      );
    }
    if (page.data.type === "cacheGet") {
      return deps.cache.get(page.data.keys).then(
        (entries) => ({ ok: true as const, entries }),
        () => ({ ok: true as const, entries: {} }),
      );
    }
    if (page.data.type === "cachePut") {
      return deps.cache.put(page.data.entries).then(
        () => ({ ok: true as const }),
        () => failure("storage"),
      );
    }
    if (page.data.type === "setActiveProvider") {
      const providerId = page.data.providerId;
      return loadSettings(deps.areas).then(async ({ settings }) => {
        if (!settings.providers.some((p) => p.id === providerId)) return failure("no_provider");
        await saveSettings(deps.areas, { ...settings, activeProviderId: providerId });
        return { ok: true as const };
      });
    }
    return loadSettings(deps.areas).then(async ({ settings }) => {
      const active = settings.providers.find((p) => p.id === settings.activeProviderId);
      return {
        ok: true as const,
        active: active === undefined ? null : await summarize(active),
        all: await Promise.all(settings.providers.map(summarize)),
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
      if (data.persistence === "persistent") {
        const { persistence, providerId, key } = data;
        return deps.storageRestricted().then((restricted) =>
          restricted
            ? storeKey(deps.areas, providerId, persistence, key).then(() => ({
                ok: true as const,
              }))
            : failure("storage_unrestricted"),
        );
      }
      return storeKey(deps.areas, data.providerId, data.persistence, data.key).then(() => ({
        ok: true as const,
      }));
    case "deleteKey":
      return deleteKey(deps.areas, data.providerId).then(() => ({ ok: true as const }));
    case "testConnection":
      return testConnection(deps, data.providerId);
    case "listConsent":
      return loadRepoConsent(deps.areas).then(
        (repos) => ({ ok: true as const, repos }),
        () => failure("storage"),
      );
    case "removeConsent":
      return removeRepoConsent(deps.areas, data.repo).then(
        () => ({ ok: true as const }),
        () => failure("storage"),
      );
    case "clearCache":
      return deps.cache.clear().then(
        () => ({ ok: true as const }),
        () => failure("storage"),
      );
  }
}
