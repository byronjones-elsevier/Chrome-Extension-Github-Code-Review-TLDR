import { z } from "zod";
import type { ConsentState } from "./consent";
import type { PageSettings } from "./page-settings";
import { isValidRouteParts, type ForgeId } from "./route";
import type { DiffError } from "./errors";

export interface DiffRequest {
  type: "diff";
  forge: ForgeId;
  owner: string;
  repo: string;
  number: number;
}

export type DiffResponse =
  { ok: true; text: string; truncated: boolean } | { ok: false; error: DiffError };

export function isDiffRequest(value: unknown): value is DiffRequest {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record["type"] === "diff" &&
    isValidRouteParts(record["forge"], record["owner"], record["repo"], record["number"])
  );
}

/** A random id the content script makes for one open dialog; the worker adds the sender's tab. */
const dialogIdSchema = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
/** A consent id: `owner/repo` for GitHub, and a path of one or more segments (ENGINEERING.md D-20). */
const CONSENT_ID = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/;
const repoSchema = z.string().regex(CONSENT_ID);

/** Messages from the content script on a supported site, answered with no key material. */
export const pageMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("settings") }),
  z.object({ type: z.literal("providers") }),
  z.object({ type: z.literal("consentStatus"), repo: repoSchema, dialogId: dialogIdSchema }),
  z.object({
    type: z.literal("setConsent"),
    repo: repoSchema,
    dialogId: dialogIdSchema,
    decision: z.enum(["once", "always"]),
  }),
  z.object({ type: z.literal("endConsent"), repo: repoSchema, dialogId: dialogIdSchema }),
  z.object({ type: z.literal("setActiveProvider"), providerId: z.string().min(1) }),
  z.object({
    type: z.literal("cacheGet"),
    keys: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(1000),
  }),
  z.object({
    type: z.literal("cachePut"),
    entries: z
      .record(
        z.string().regex(/^[0-9a-f]{64}$/),
        z.object({
          summary: z.string().min(1).max(600),
          category: z.enum([
            "logic",
            "api",
            "config",
            "dependency",
            "test",
            "docs",
            "build",
            "other",
          ]),
          priority: z.number().int().min(1).max(5).optional(),
        }),
      )
      .refine((entries) => Object.keys(entries).length <= 1000),
  }),
]);

/** Messages from the options page only; the worker checks the sender's URL. */
export const adminMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("keyStatus") }),
  z.object({
    type: z.literal("setKey"),
    providerId: z.string().min(1),
    key: z.string().min(1).max(4096).optional(),
    persistence: z.enum(["persistent", "session"]),
  }),
  z.object({ type: z.literal("deleteKey"), providerId: z.string().min(1) }),
  z.object({ type: z.literal("testConnection"), providerId: z.string().min(1) }),
  z.object({ type: z.literal("clearCache") }),
  z.object({ type: z.literal("listConsent") }),
  z.object({ type: z.literal("removeConsent"), repo: repoSchema }),
]);

/** Messages on the long-lived `llm` port from the content script (section 3.5). */
export const portMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("explain"),
    requestId: z.string().min(1).max(64),
    providerId: z.string().min(1),
    /** Fingerprint of the endpoint the owner approved; the worker refuses a changed one. */
    endpoint: z.string().regex(/^[0-9a-f]{64}$/),
    dialogId: dialogIdSchema,
    repo: repoSchema,
    system: z.string().max(20_000),
    user: z.string().max(2_000_000),
    schemaName: z.literal("report_explanations"),
    /** Ask for a review priority on every explanation; picks the ranking schema. */
    ranked: z.boolean().optional(),
    /** The second pass over the finished summaries; picks the overview or the overview-and-ratings schema. */
    synthesis: z.enum(["overview", "ranked"]).optional(),
  }),
  z.object({ type: z.literal("cancel"), requestId: z.string().min(1).max(64) }),
  z.object({ type: z.literal("ping") }),
]);
export type PortMessage = z.infer<typeof portMessageSchema>;

export type PageMessage = z.infer<typeof pageMessageSchema>;
export type AdminMessage = z.infer<typeof adminMessageSchema>;

export interface ProviderSummary {
  id: string;
  kind: string;
  maxOutputTokens: number;
  name: string;
  model: string;
  host: string;
  /** SHA-256 of the endpoint URL. The dialog binds the owner's approval to it without seeing the URL. */
  endpoint: string;
}

export type SettingsResponse = { ok: true; settings: PageSettings };
export type ProvidersResponse = {
  ok: true;
  active: ProviderSummary | null;
  all: ProviderSummary[];
};
export type CacheGetResponse = {
  ok: true;
  entries: Record<string, { summary: string; category: string; priority?: number }>;
};
export type ConsentStatusResponse = { ok: true } & ConsentState;
export type ConsentListResponse = { ok: true; repos: Record<string, "allow" | "deny"> };
export type KeyStatusResponse = { ok: true; status: Record<string, boolean> };
export type AckResponse = { ok: true } | { ok: false; error: { code: string; message: string } };
/** What the structured-output check found: the format the server accepted, or why none worked. */
export type StructuredCheck =
  | { ok: true; format: "json_schema" | "json_object" | "prompt" }
  | { ok: false; message: string; detail?: string };
/** `detail` is the call and reply as text with the key hidden; only Test connection fills it. */
export type TestResponse =
  | { ok: true; durationMs: number; structured: StructuredCheck }
  | { ok: false; error: { code: string; message: string }; detail?: string };
