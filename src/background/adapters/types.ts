import type { Provider } from "../../shared/settings";

/** A request to a provider. Without `schema` the reply is plain text (Test connection). */
export interface LlmRequest {
  system: string;
  user: string;
  schema?: { name: string; jsonSchema: Record<string, unknown> };
  /** OpenAI-compatible only: ask for a JSON object when the server rejects `json_schema`. */
  jsonObjectFallback?: boolean;
  /** OpenAI-compatible only: send no `response_format` at all; the schema is in the prompt text. */
  promptOnly?: boolean;
  /** OpenAI-compatible only: send `max_completion_tokens`, which newer models require instead of `max_tokens`. */
  completionTokens?: boolean;
  /** OpenAI-compatible only: send no `temperature`, which reasoning models reject. */
  omitTemperature?: boolean;
}

export interface BuiltRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export type ParsedReply = { ok: true; value: unknown } | { ok: false };

export interface Adapter {
  build(provider: Provider, key: string | undefined, request: LlmRequest): BuiltRequest;
  parse(json: unknown, request: LlmRequest): ParsedReply;
}

/** Merges header sets; later sets replace earlier ones by case-insensitive name, so no name is sent twice. */
export function mergeHeaders(...sets: Record<string, string>[]): Record<string, string> {
  const merged = new Map<string, [string, string]>();
  for (const set of sets) {
    for (const [name, value] of Object.entries(set)) merged.set(name.toLowerCase(), [name, value]);
  }
  return Object.fromEntries(merged.values());
}
