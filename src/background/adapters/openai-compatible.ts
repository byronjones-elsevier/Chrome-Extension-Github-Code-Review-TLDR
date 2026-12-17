import { mergeHeaders, type Adapter, type ParsedReply } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** OpenAI-compatible Chat Completions (ENGINEERING.md section 3.6). */
export const openAiAdapter: Adapter = {
  build(provider, key, request) {
    const headers = mergeHeaders(
      { "content-type": "application/json" },
      provider.extraHeaders,
      key === undefined ? {} : { authorization: `Bearer ${key}` },
    );
    const jsonMode = request.schema !== undefined && request.jsonObjectFallback === true;
    const system =
      jsonMode && request.schema !== undefined
        ? `${request.system}\n\nRespond with one JSON object that matches this JSON Schema:\n${JSON.stringify(request.schema.jsonSchema)}`
        : request.system;
    const body: Record<string, unknown> = {
      model: provider.model,
      max_tokens: provider.maxOutputTokens,
      temperature: provider.temperature,
      messages: [
        { role: "system", content: system },
        { role: "user", content: request.user },
      ],
    };
    if (request.schema !== undefined) {
      body["response_format"] = jsonMode
        ? { type: "json_object" }
        : {
            type: "json_schema",
            json_schema: {
              name: request.schema.name,
              strict: true,
              schema: request.schema.jsonSchema,
            },
          };
    }
    return { url: `${provider.baseUrl}/chat/completions`, headers, body: JSON.stringify(body) };
  },

  parse(json, request): ParsedReply {
    if (!isRecord(json) || !Array.isArray(json["choices"])) return { ok: false };
    const first: unknown = json["choices"][0];
    const message = isRecord(first) ? first["message"] : undefined;
    const content = isRecord(message) ? message["content"] : undefined;
    if (typeof content !== "string" || content === "") return { ok: false };
    if (request.schema === undefined) return { ok: true, value: content };
    try {
      return { ok: true, value: JSON.parse(content) as unknown };
    } catch {
      return { ok: false };
    }
  },
};
