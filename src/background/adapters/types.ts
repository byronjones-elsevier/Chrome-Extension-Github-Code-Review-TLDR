import type { Provider } from "../../shared/settings";

/** A request to a provider. Without `schema` the reply is plain text (Test connection). */
export interface LlmRequest {
  system: string;
  user: string;
  schema?: { name: string; jsonSchema: Record<string, unknown> };
  /** OpenAI-compatible only: ask for a JSON object when the server rejects `json_schema`. */
  jsonObjectFallback?: boolean;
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
