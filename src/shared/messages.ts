import { z } from "zod";
import type { PageSettings } from "./page-settings";
import { isValidRouteParts } from "./route";
import type { DiffError } from "./errors";

export interface DiffRequest {
  type: "diff";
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
    isValidRouteParts(record["owner"], record["repo"], record["number"])
  );
}

/** Messages from the content script (github.com), answered with no key material. */
export const pageMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("settings") }),
  z.object({ type: z.literal("providers") }),
  z.object({ type: z.literal("setActiveProvider"), providerId: z.string().min(1) }),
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
]);

export type PageMessage = z.infer<typeof pageMessageSchema>;
export type AdminMessage = z.infer<typeof adminMessageSchema>;

export interface ProviderSummary {
  id: string;
  name: string;
  model: string;
  host: string;
}

export type SettingsResponse = { ok: true; settings: PageSettings };
export type ProvidersResponse = {
  ok: true;
  active: ProviderSummary | null;
  all: ProviderSummary[];
};
export type KeyStatusResponse = { ok: true; status: Record<string, boolean> };
export type AckResponse = { ok: true } | { ok: false; error: { code: string; message: string } };
export type TestResponse =
  { ok: true; durationMs: number } | { ok: false; error: { code: string; message: string } };
