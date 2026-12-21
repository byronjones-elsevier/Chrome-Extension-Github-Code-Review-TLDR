import { beforeEach, describe, expect, it, vi } from "vitest";
import { anthropicAdapter } from "../../src/background/adapters/anthropic";
import { openAiAdapter } from "../../src/background/adapters/openai-compatible";
import { callProvider, resetJsonObjectMemory } from "../../src/background/llm";
import type { Provider } from "../../src/shared/settings";

const anthropic: Provider = {
  id: "a",
  name: "Claude",
  kind: "anthropic",
  baseUrl: "https://api.anthropic.com",
  model: "claude-sonnet-5-5",
  extraHeaders: { "X-Team": "platform" },
  maxOutputTokens: 1000,
  temperature: 0.1,
  keyPersistence: "persistent",
};
const openai: Provider = {
  ...anthropic,
  id: "o",
  name: "GPT",
  kind: "openai-compatible",
  baseUrl: "https://api.openai.com/v1",
  extraHeaders: {},
};
const schema = { name: "report_explanations", jsonSchema: { type: "object" } };

describe("anthropic adapter (section 3.6)", () => {
  it("builds the Messages request with a forced tool", () => {
    const built = anthropicAdapter.build(anthropic, "sk-1", { system: "S", user: "U", schema });
    expect(built.url).toBe("https://api.anthropic.com/v1/messages");
    expect(built.headers).toMatchObject({
      "x-api-key": "sk-1",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      "X-Team": "platform",
    });
    expect(built.headers).not.toHaveProperty("anthropic-dangerous-direct-browser-access");
    const body = JSON.parse(built.body) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: "claude-sonnet-5-5",
      max_tokens: 1000,
      temperature: 0.1,
      system: "S",
      messages: [{ role: "user", content: "U" }],
      tool_choice: { type: "tool", name: "report_explanations" },
    });
  });

  it("omits the key header without a key and the tool without a schema", () => {
    const built = anthropicAdapter.build(anthropic, undefined, { system: "S", user: "U" });
    expect(built.headers).not.toHaveProperty("x-api-key");
    expect(JSON.parse(built.body)).not.toHaveProperty("tools");
  });

  it("reads the tool input or the text", () => {
    const reply = { content: [{ type: "tool_use", input: { a: 1 } }] };
    expect(anthropicAdapter.parse(reply, { system: "", user: "", schema })).toEqual({
      ok: true,
      value: { a: 1 },
    });
    expect(
      anthropicAdapter.parse({ content: [{ type: "text", text: "OK" }] }, { system: "", user: "" }),
    ).toEqual({ ok: true, value: "OK" });
    expect(anthropicAdapter.parse({ content: [] }, { system: "", user: "", schema })).toEqual({
      ok: false,
    });
    expect(anthropicAdapter.parse("x", { system: "", user: "" })).toEqual({ ok: false });
  });
});

describe("openai-compatible adapter (section 3.6)", () => {
  it("builds Chat Completions with a strict json_schema", () => {
    const built = openAiAdapter.build(openai, "sk-2", { system: "S", user: "U", schema });
    expect(built.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(built.headers["authorization"]).toBe("Bearer sk-2");
    const body = JSON.parse(built.body) as Record<string, unknown>;
    expect(body["response_format"]).toEqual({
      type: "json_schema",
      json_schema: { name: "report_explanations", strict: true, schema: { type: "object" } },
    });
  });

  it("states the schema in the prompt in json_object mode", () => {
    const built = openAiAdapter.build(openai, undefined, {
      system: "S",
      user: "U",
      schema,
      jsonObjectFallback: true,
    });
    expect(built.headers).not.toHaveProperty("authorization");
    const body = JSON.parse(built.body) as {
      response_format: unknown;
      messages: { content: string }[];
    };
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0]?.content).toContain('"type":"object"');
  });

  it("parses message content as JSON when a schema is given", () => {
    const reply = { choices: [{ message: { content: '{"a":1}' } }] };
    expect(openAiAdapter.parse(reply, { system: "", user: "", schema })).toEqual({
      ok: true,
      value: { a: 1 },
    });
    expect(
      openAiAdapter.parse(
        { choices: [{ message: { content: "nope" } }] },
        { system: "", user: "", schema },
      ),
    ).toEqual({ ok: false });
    expect(
      openAiAdapter.parse({ choices: [{ message: { content: "OK" } }] }, { system: "", user: "" }),
    ).toEqual({ ok: true, value: "OK" });
  });
});

function reply(status: number, body: unknown): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

describe("callProvider (section 8 error mapping)", () => {
  beforeEach(() => resetJsonObjectMemory());

  it("sends credentials omitted and refuses redirects (REQ-PROV-5)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(reply(200, { content: [{ type: "text", text: "OK" }] }));
    const result = await callProvider(
      anthropic,
      "k",
      { system: "", user: "" },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({ ok: true, value: "OK" });
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("error");
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://api.anthropic.com/v1/messages");
  });

  it.each([
    [429, { error: { code: "insufficient_quota", message: "You exceeded your current quota" } }],
    [400, { error: { message: "Your credit balance is too low to access the API" } }],
    [402, { error: { message: "credit balance is too low" } }],
  ])("tells an out-of-credit %i apart from a rate limit", async (status, body) => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(status, body));
    const result = await callProvider(
      anthropic,
      "k",
      { system: "", user: "" },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "quota",
        message:
          "Claude says the account is out of credit or over its spending limit. Check the plan and billing at the provider, then try again.",
      },
    });
  });

  it("keeps a plain 429 a rate limit", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(reply(429, { error: { code: "rate_limit_exceeded" } }));
    const result = await callProvider(
      anthropic,
      "k",
      { system: "", user: "" },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "rate_limit" } });
  });

  it.each([
    [401, "auth", "Claude rejected the API key."],
    [403, "auth", "Claude rejected the API key."],
    [429, "rate_limit", "Claude is rate limiting requests. Try again later."],
    [500, "server", "Claude returned a server error."],
    [
      404,
      "bad_request",
      "Claude rejected the request (status 404). Check the model name and base URL.",
    ],
  ])("maps HTTP %i", async (status, code, message) => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(status, { error: "x" }));
    const result = await callProvider(
      anthropic,
      "k",
      { system: "", user: "" },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({ ok: false, error: { code, message } });
  });

  it("maps a fetch failure to network and never echoes the key or URL", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch sk-secret"));
    const result = await callProvider(
      anthropic,
      "sk-secret",
      { system: "", user: "" },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "network",
        message:
          "Could not reach api.anthropic.com. Check the URL, your network or proxy, and the certificate.",
      },
    });
    expect(JSON.stringify(result)).not.toContain("sk-secret");
  });

  it("maps a slow server to timeout", async () => {
    const fetchImpl = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const result = await callProvider(
      anthropic,
      "k",
      { system: "", user: "" },
      { timeoutMs: 20, fetchImpl },
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "timeout", message: "Claude did not respond in time." },
    });
  });

  it("maps a caller abort to cancelled", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
          controller.abort();
        }),
    );
    const result = await callProvider(
      anthropic,
      "k",
      { system: "", user: "" },
      { timeoutMs: 1000, signal: controller.signal, fetchImpl },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "cancelled" } });
  });

  it("maps an unreadable body to bad_output", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(200, "not json"));
    const result = await callProvider(
      anthropic,
      "k",
      { system: "", user: "" },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "bad_output" } });
  });

  it("retries once with json_object when the server rejects response_format, then remembers", async () => {
    const good = { choices: [{ message: { content: '{"ok":true}' } }] };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        reply(400, { error: { message: "unsupported response_format json_schema" } }),
      )
      .mockResolvedValueOnce(reply(200, good))
      .mockResolvedValueOnce(reply(200, good));
    const options = { timeoutMs: 1000, fetchImpl };
    const first = await callProvider(openai, "k", { system: "", user: "", schema }, options);
    expect(first).toMatchObject({ ok: true, value: { ok: true } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse((fetchImpl.mock.calls[1]?.[1] as RequestInit).body as string).response_format,
    ).toEqual({ type: "json_object" });
    await callProvider(openai, "k", { system: "", user: "", schema }, options);
    expect(
      JSON.parse((fetchImpl.mock.calls[2]?.[1] as RequestInit).body as string).response_format,
    ).toEqual({ type: "json_object" });
  });

  it("steps down to no response_format when json_object is rejected too, then remembers", async () => {
    const good = { choices: [{ message: { content: '{"ok":true}' } }] };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(reply(400, { error: { message: "unsupported response_format" } }))
      .mockResolvedValueOnce(reply(422, { detail: "json_object is not supported" }))
      .mockResolvedValue(reply(200, good));
    const options = { timeoutMs: 1000, fetchImpl };
    const first = await callProvider(openai, "k", { system: "", user: "", schema }, options);
    expect(first).toMatchObject({ ok: true, value: { ok: true } });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const last = JSON.parse((fetchImpl.mock.calls[2]?.[1] as RequestInit).body as string);
    expect(last.response_format).toBeUndefined();
    expect(last.messages[0].content).toContain("JSON Schema");
    await callProvider(openai, "k", { system: "", user: "", schema }, options);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("renames max_tokens and drops temperature when a newer model refuses them, then remembers", async () => {
    const good = { choices: [{ message: { content: '{"ok":true}' } }] };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        reply(400, {
          error: {
            message:
              "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
          },
        }),
      )
      .mockResolvedValueOnce(
        reply(400, {
          error: {
            message:
              "Unsupported value: 'temperature' does not support 0.2 with this model. Only the default (1) value is supported.",
          },
        }),
      )
      .mockResolvedValue(reply(200, good));
    const options = { timeoutMs: 1000, fetchImpl };
    const bodyOf = (n: number): Record<string, unknown> =>
      JSON.parse((fetchImpl.mock.calls[n]?.[1] as RequestInit).body as string);
    const first = await callProvider(openai, "k", { system: "", user: "", schema }, options);
    expect(first).toMatchObject({ ok: true, value: { ok: true } });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(bodyOf(0)).toMatchObject({ max_tokens: openai.maxOutputTokens });
    expect(bodyOf(1)).toMatchObject({ max_completion_tokens: openai.maxOutputTokens });
    expect(bodyOf(1)["max_tokens"]).toBeUndefined();
    expect(bodyOf(2)["temperature"]).toBeUndefined();
    expect(bodyOf(2)).toMatchObject({ max_completion_tokens: openai.maxOutputTokens });
    await callProvider(openai, "k", { system: "", user: "", schema }, options);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(bodyOf(3)["max_tokens"]).toBeUndefined();
    expect(bodyOf(3)["temperature"]).toBeUndefined();
  });

  it("keeps the call and reply as text on request, with the key hidden", async () => {
    const key = "sk-secret-key-123456";
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(reply(400, { error: { message: `bad model, key ${key} is fine` } }));
    const request = { system: "sys", user: "hello" };
    const withDetail = await callProvider(openai, key, request, {
      timeoutMs: 1000,
      fetchImpl,
      captureDetail: true,
    });
    expect(withDetail.ok).toBe(false);
    const detail = withDetail.ok ? "" : (withDetail.detail ?? "");
    expect(detail).toContain("POST https://");
    expect(detail).toContain("/chat/completions");
    expect(detail).toContain("authorization: ***");
    expect(detail).toContain('"content":"hello"');
    expect(detail).toContain("HTTP 400");
    expect(detail).toContain("bad model");
    expect(detail).not.toContain(key);
    const without = await callProvider(openai, key, request, { timeoutMs: 1000, fetchImpl });
    expect(without).not.toHaveProperty("detail");
  });

  it("cuts a long request body, as a request that carries code would be", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(400, { error: { message: "x" } }));
    const result = await callProvider(
      openai,
      "k-12345678",
      { system: "", user: "y".repeat(20_000) },
      { timeoutMs: 1000, fetchImpl, captureDetail: true },
    );
    const detail = result.ok ? "" : (result.detail ?? "");
    expect(detail.length).toBeLessThan(13_000);
    expect(detail).toContain("more characters not shown");
  });

  it("keeps the request when no reply arrives", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const result = await callProvider(
      openai,
      "k-12345678",
      { system: "", user: "x" },
      { timeoutMs: 1000, fetchImpl, captureDetail: true },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "network" } });
    expect(result.ok ? "" : result.detail).toContain("No reply was received.");
  });

  it("does not loop when a 400 names neither the format nor a tweakable parameter", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(400, { error: { message: "bad model" } }));
    const result = await callProvider(
      openai,
      "k",
      { system: "", user: "", schema },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "bad_request" } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("accepts JSON wrapped in a code fence or after a think block", async () => {
    const wrapped = (content: string): Response =>
      reply(200, { choices: [{ message: { content } }] });
    for (const content of [
      '```json\n{"ok":true}\n```',
      '<think>Let me reason {not json}</think>\n{"ok":true}',
      'Here you go: {"ok":true} Hope that helps.',
    ]) {
      const fetchImpl = vi.fn().mockResolvedValue(wrapped(content));
      const result = await callProvider(
        openai,
        "k",
        { system: "", user: "", schema },
        { timeoutMs: 1000, fetchImpl },
      );
      expect(result, content).toMatchObject({ ok: true, value: { ok: true } });
    }
    const bad = vi.fn().mockResolvedValue(wrapped("no json here"));
    expect(
      await callProvider(
        openai,
        "k",
        { system: "", user: "", schema },
        { timeoutMs: 1000, fetchImpl: bad },
      ),
    ).toMatchObject({ ok: false, error: { code: "bad_output" } });
  });

  it("explains a refusal from a local server instead of blaming the key", async () => {
    const local = { ...openai, baseUrl: "http://localhost:11434/v1", name: "Local" };
    const fetchImpl = vi.fn().mockResolvedValue(reply(403, { error: "forbidden" }));
    const result = await callProvider(
      local,
      undefined,
      { system: "", user: "" },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "auth" } });
    expect(JSON.stringify(result)).toContain("OLLAMA_ORIGINS");
    expect(JSON.stringify(result)).not.toContain("rejected the API key");
  });

  it("does not retry other 400 errors", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(400, { error: { message: "bad model" } }));
    const result = await callProvider(
      openai,
      "k",
      { system: "", user: "", schema },
      { timeoutMs: 1000, fetchImpl },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, error: { code: "bad_request" } });
  });
});

describe("review fixes", () => {
  it("replaces default headers case-insensitively instead of duplicating them", () => {
    const custom = {
      ...anthropic,
      extraHeaders: { "Content-Type": "application/json", "Anthropic-Version": "2024-01-01" },
    };
    const built = anthropicAdapter.build(custom, "k", { system: "s", user: "u" });
    const names = Object.keys(built.headers).map((n) => n.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(built.headers["Anthropic-Version"]).toBe("2024-01-01");
  });

  it("reports a timeout when a 400 body stalls", async () => {
    resetJsonObjectMemory();
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
      const stalled = new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
        },
      });
      return Promise.resolve(new Response(stalled, { status: 400 }));
    });
    const result = await callProvider(
      { ...openai },
      "k",
      { system: "s", user: "u", schema: { name: "n", jsonSchema: {} } },
      { timeoutMs: 30, fetchImpl },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "timeout" } });
  });
});
