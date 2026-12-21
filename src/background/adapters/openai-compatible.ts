import { mergeHeaders, type Adapter, type ParsedReply } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Pulls the JSON object out of a model's text. Local and reasoning models often
 * wrap it in a Markdown fence or put a `<think>` block before it, which a strict
 * parse would reject.
 */
export function extractJson(content: string): unknown {
  const text = content
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*?<\/think>/i, "")
    .trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1]?.trim();
  for (const candidate of [text, fenced]) {
    if (candidate === undefined) continue;
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // Try the next form.
    }
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object");
  return JSON.parse(text.slice(start, end + 1)) as unknown;
}

/** OpenAI-compatible Chat Completions (ENGINEERING.md section 3.6). */
export const openAiAdapter: Adapter = {
  build(provider, key, request) {
    const headers = mergeHeaders(
      { "content-type": "application/json" },
      provider.extraHeaders,
      key === undefined ? {} : { authorization: `Bearer ${key}` },
    );
    const promptOnly = request.schema !== undefined && request.promptOnly === true;
    const jsonMode =
      request.schema !== undefined && (request.jsonObjectFallback === true || promptOnly);
    const system =
      jsonMode && request.schema !== undefined
        ? `${request.system}\n\nRespond with one JSON object that matches this JSON Schema:\n${JSON.stringify(request.schema.jsonSchema)}`
        : request.system;
    const body: Record<string, unknown> = {
      model: provider.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: request.user },
      ],
    };
    body[request.completionTokens === true ? "max_completion_tokens" : "max_tokens"] =
      provider.maxOutputTokens;
    if (request.omitTemperature !== true) body["temperature"] = provider.temperature;
    if (request.schema !== undefined && !promptOnly) {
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
      return { ok: true, value: extractJson(content) };
    } catch {
      return { ok: false };
    }
  },
};
