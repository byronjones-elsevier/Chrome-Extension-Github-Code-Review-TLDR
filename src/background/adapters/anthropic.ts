import { mergeHeaders, type Adapter, type ParsedReply } from "./types";

const TOOL_NAME = "report_explanations";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Anthropic Messages API (ENGINEERING.md section 3.6). */
export const anthropicAdapter: Adapter = {
  build(provider, key, request) {
    const headers = mergeHeaders(
      { "content-type": "application/json", "anthropic-version": "2023-06-01" },
      provider.extraHeaders,
      key === undefined ? {} : { "x-api-key": key },
    );
    const body: Record<string, unknown> = {
      model: provider.model,
      max_tokens: provider.maxOutputTokens,
      temperature: provider.temperature,
      system: request.system,
      messages: [{ role: "user", content: request.user }],
    };
    if (request.schema !== undefined) {
      body["tools"] = [
        {
          name: TOOL_NAME,
          description: "Report the explanations for the requested sections.",
          input_schema: request.schema.jsonSchema,
        },
      ];
      body["tool_choice"] = { type: "tool", name: TOOL_NAME };
    }
    return { url: `${provider.baseUrl}/v1/messages`, headers, body: JSON.stringify(body) };
  },

  parse(json, request): ParsedReply {
    if (!isRecord(json) || !Array.isArray(json["content"])) return { ok: false };
    const blocks = json["content"].filter(isRecord);
    if (request.schema !== undefined) {
      const tool = blocks.find((block) => block["type"] === "tool_use");
      return tool === undefined ? { ok: false } : { ok: true, value: tool["input"] };
    }
    const text = blocks
      .filter((block) => block["type"] === "text" && typeof block["text"] === "string")
      .map((block) => String(block["text"]))
      .join("");
    return text === "" ? { ok: false } : { ok: true, value: text };
  },
};
