import { z } from "zod";
import { DEFAULT_CONTEXT_LINES } from "./constants";

import { DEFAULT_EXCLUDE_GLOBS } from "./exclude-globs";

export { DEFAULT_EXCLUDE_GLOBS };

/** Header names that are set through the key field, never as extra headers. */
const RESERVED_HEADERS = new Set(["authorization", "x-api-key", "host", "cookie"]);

/** Names that carry credentials belong in the key field, where they stay out of settings and exports (REQ-SEC-4). */
const CREDENTIAL_HEADER = /key|token|secret|auth|password|credential|cookie|session/i;

export const PROVIDER_MESSAGES = {
  baseUrl: "Enter a valid https URL (http is allowed only for localhost).",
  model: "Enter a model name.",
  name: "Enter a unique name (1 to 60 characters).",
  header: "Header name not allowed.",
  maxOutputTokens: "Enter a whole number from 256 to 16000.",
  temperature: "Enter a number from 0 to 1.",
} as const;

/**
 * Validates and normalizes a provider base URL (section 3.2): https, or http
 * only for localhost and 127.0.0.1; no credentials, query, or fragment; the
 * trailing slash is stripped. Returns null when invalid.
 */
export function normalizeBaseUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const schemeOk = url.protocol === "https:" || (url.protocol === "http:" && local);
  if (!schemeOk || url.username !== "" || url.password !== "") return null;
  if (url.search !== "" || url.hash !== "" || raw.includes("?") || raw.includes("#")) return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** The permission match pattern for a base URL's origin (REQ-PROV-3). Ports are not part of patterns. */
export function originPattern(baseUrl: string): string {
  const url = new URL(baseUrl);
  return `${url.protocol}//${url.hostname}/*`;
}

const providerSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1, PROVIDER_MESSAGES.name).max(60, PROVIDER_MESSAGES.name),
    kind: z.enum(["anthropic", "openai-compatible", "chrome-builtin"]),
    /** Empty for the Chrome built-in model, which has no address. */
    baseUrl: z.string(),
    model: z
      .string()
      .min(1, PROVIDER_MESSAGES.model)
      .max(120, PROVIDER_MESSAGES.model)
      .regex(/^\S+$/, PROVIDER_MESSAGES.model),
    extraHeaders: z
      .record(z.string(), z.string())
      .default({})
      .refine(
        (headers) =>
          Object.keys(headers).every(
            (name) =>
              /^[A-Za-z0-9-]+$/.test(name) &&
              !RESERVED_HEADERS.has(name.toLowerCase()) &&
              !CREDENTIAL_HEADER.test(name),
          ),
        PROVIDER_MESSAGES.header,
      )
      .refine(
        (headers) => Object.values(headers).every((value) => !/[\r\n]/.test(value)),
        PROVIDER_MESSAGES.header,
      ),
    maxOutputTokens: z
      .number()
      .int(PROVIDER_MESSAGES.maxOutputTokens)
      .min(256, PROVIDER_MESSAGES.maxOutputTokens)
      .max(16000, PROVIDER_MESSAGES.maxOutputTokens)
      .default(2048),
    temperature: z
      .number(PROVIDER_MESSAGES.temperature)
      .min(0, PROVIDER_MESSAGES.temperature)
      .max(1, PROVIDER_MESSAGES.temperature)
      .default(0.2),
    keyPersistence: z.enum(["persistent", "session"]).default("persistent"),
  })
  .superRefine((provider, context) => {
    const valid =
      provider.kind === "chrome-builtin"
        ? provider.baseUrl === ""
        : normalizeBaseUrl(provider.baseUrl) === provider.baseUrl;
    if (!valid)
      context.addIssue({ code: "custom", path: ["baseUrl"], message: PROVIDER_MESSAGES.baseUrl });
  });

const providersSchema = z
  .array(providerSchema)
  .default([])
  .refine((list) => new Set(list.map((p) => p.name)).size === list.length, PROVIDER_MESSAGES.name)
  .refine((list) => new Set(list.map((p) => p.id)).size === list.length, "Duplicate provider id.");

const privacySchema = z.object({
  consentMode: z.enum(["ask", "allow", "deny"]).default("ask"),
  redactSecrets: z.boolean().default(true),
  includePrTitle: z.boolean().default(true),
  includePrDescription: z.boolean().default(false),
  confirmAboveTokens: z.number().int().min(1).max(10_000_000).default(50_000),
  excludeGlobs: z
    .array(z.string().min(1).max(200))
    .max(200)
    .default([...DEFAULT_EXCLUDE_GLOBS]),
});

const filtersSchema = z.object({
  formatting: z.boolean().default(true),
  comment: z.boolean().default(true),
  importReorder: z.boolean().default(true),
  movesAndRenames: z.boolean().default(true),
});

const diffSchema = z.object({
  contextLines: z.number().int().min(0).max(10).default(DEFAULT_CONTEXT_LINES),
});

const explainSchema = z.object({
  language: z.string().trim().min(1).max(40).default("auto"),
  detail: z.enum(["brief", "standard"]).default("standard"),
  rankByPriority: z.boolean().default(false),
  errorDetails: z.boolean().default(false),
  overview: z.boolean().default(true),
});

const limitsSchema = z.object({
  concurrency: z.number().int().min(1).max(8).default(3),
  requestTimeoutMs: z.number().int().min(5000).max(300_000).default(90_000),
  maxInputTokensPerRequest: z.number().int().min(2000).max(200_000).default(24_000),
  maxSectionsPerRun: z.number().int().min(1).max(1000).default(200),
  builtinSectionsPerRequest: z.number().int().min(1).max(20).default(2),
});

const SECTION_SCHEMAS = {
  providers: providersSchema,
  activeProviderId: z.string().nullable().default(null),
  privacy: privacySchema,
  filters: filtersSchema,
  diff: diffSchema,
  explain: explainSchema,
  limits: limitsSchema,
} as const;

export type Provider = z.infer<typeof providerSchema>;

/** Name of the Chrome built-in model, shown where other providers show a host. */
export const BUILTIN_HOST = "this device";

/** The Chrome built-in model runs on the device, in the page; nothing is sent, so no address, key, or permission applies. */
export function isBuiltin(provider: Pick<Provider, "kind">): boolean {
  return provider.kind === "chrome-builtin";
}

/** The provider's host, or "this device" for the Chrome built-in model. */
export function hostOf(provider: Pick<Provider, "kind" | "baseUrl">): string {
  return isBuiltin(provider) ? BUILTIN_HOST : new URL(provider.baseUrl).host;
}

/** The provider that Add > Chrome built-in model saves. */
export function builtinProvider(id: string, name: string): Provider {
  return {
    id,
    name,
    kind: "chrome-builtin",
    baseUrl: "",
    model: "chrome-built-in",
    extraHeaders: {},
    maxOutputTokens: 1024,
    temperature: 0.2,
    keyPersistence: "session",
  };
}
export type Settings = {
  schemaVersion: 1;
  providers: Provider[];
  activeProviderId: string | null;
  privacy: z.infer<typeof privacySchema>;
  filters: z.infer<typeof filtersSchema>;
  diff: z.infer<typeof diffSchema>;
  explain: z.infer<typeof explainSchema>;
  limits: z.infer<typeof limitsSchema>;
};

type SectionKey = keyof typeof SECTION_SCHEMAS;
const SECTION_KEYS = Object.keys(SECTION_SCHEMAS) as SectionKey[];

function emptyObjectDefaults(key: SectionKey): unknown {
  return SECTION_SCHEMAS[key].parse(
    key === "providers" ? [] : key === "activeProviderId" ? null : {},
  );
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  schemaVersion: 1,
  providers: emptyObjectDefaults("providers") as Settings["providers"],
  activeProviderId: null,
  privacy: emptyObjectDefaults("privacy") as Settings["privacy"],
  filters: emptyObjectDefaults("filters") as Settings["filters"],
  diff: emptyObjectDefaults("diff") as Settings["diff"],
  explain: emptyObjectDefaults("explain") as Settings["explain"],
  limits: emptyObjectDefaults("limits") as Settings["limits"],
});

export interface ParsedSettings {
  settings: Settings;
  /** Top-level keys that were invalid and fell back to defaults (REQ-CFG-2). Never contains values. */
  invalidKeys: string[];
}

/** A fresh copy of the defaults. */
export function defaultSettings(): Settings {
  return structuredClone(DEFAULT_SETTINGS) as Settings;
}

/**
 * Validates stored settings key by key: an invalid key falls back to its
 * default and is reported by name only (REQ-CFG-2, REQ-CFG-1).
 */
export function parseSettings(raw: unknown): ParsedSettings {
  const settings = defaultSettings();
  const invalidKeys: string[] = [];
  if (raw === undefined || raw === null) return { settings, invalidKeys };
  if (typeof raw !== "object" || Array.isArray(raw)) return { settings, invalidKeys: ["settings"] };
  const record = raw as Record<string, unknown>;
  const target = settings as unknown as Record<string, unknown>;
  for (const key of SECTION_KEYS) {
    if (!(key in record)) continue;
    const result = SECTION_SCHEMAS[key].safeParse(record[key]);
    if (result.success) target[key] = result.data;
    else invalidKeys.push(key);
  }
  const active = settings.activeProviderId;
  if (active !== null && !settings.providers.some((provider) => provider.id === active)) {
    settings.activeProviderId = null;
    invalidKeys.push("activeProviderId");
  }
  return { settings, invalidKeys };
}

export type SettingsCheck =
  | { ok: true; settings: Settings }
  /** `keys` are the invalid sections; `fields` are `section.field` paths where known. */
  | { ok: false; keys: string[]; fields: string[] };

/**
 * Strict validation for writes and imports: the value must be a settings object
 * of the supported version and every section must be valid.
 */
export function validateSettings(raw: unknown): SettingsCheck {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, keys: ["settings"], fields: [] };
  }
  const record = raw as Record<string, unknown>;
  if (record["schemaVersion"] !== 1) return { ok: false, keys: ["schemaVersion"], fields: [] };
  const { settings, invalidKeys } = parseSettings(raw);
  if (invalidKeys.length === 0) return { ok: true, settings };
  const fields: string[] = [];
  for (const key of invalidKeys) {
    if (!(key in SECTION_SCHEMAS) || key === "activeProviderId") continue;
    const result = SECTION_SCHEMAS[key as SectionKey].safeParse(record[key]);
    if (result.success) continue;
    for (const issue of result.error.issues) fields.push([key, ...issue.path].join("."));
  }
  return { ok: false, keys: invalidKeys, fields };
}

/** The first validation message for a provider field set, keyed by field name. */
export function providerErrors(input: unknown): Record<string, string> {
  const result = providerSchema.safeParse(input);
  if (result.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? "provider");
    errors[field] ??= issue.message;
  }
  return errors;
}

/** The export document: settings without keys (REQ-CFG-3). */
export function exportSettings(settings: Settings): string {
  return JSON.stringify(settings, null, 2);
}
