import { describe, expect, it, vi } from "vitest";
import { createBuiltinClient } from "../../src/content/builtin-client";
import {
  availabilityError,
  builtinApi,
  prepareBuiltin,
  runBuiltin,
  type BuiltinApi,
  type BuiltinAvailability,
  type BuiltinSession,
} from "../../src/shared/builtin-model";
import { OUTPUT_JSON_SCHEMA, RANKED_OUTPUT_JSON_SCHEMA } from "../../src/ai/schema";

function fakeApi(
  status: BuiltinAvailability,
  reply: string | Error = '{"explanations":[]}',
): { api: BuiltinApi; session: BuiltinSession; created: unknown[] } {
  const session: BuiltinSession = {
    prompt: vi.fn(() => (reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply))),
    destroy: vi.fn(),
  };
  const created: unknown[] = [];
  const api: BuiltinApi = {
    availability: () => Promise.resolve(status),
    create: (options) => {
      created.push(options);
      return Promise.resolve(session);
    },
  };
  return { api, session, created };
}

const request = { system: "sys", user: "usr", schema: { type: "object" }, timeoutMs: 1000 };

describe("Chrome built-in model", () => {
  it("is missing when the browser has no LanguageModel", () => {
    expect(builtinApi({})).toBeUndefined();
    expect(builtinApi({ LanguageModel: {} })).toBeUndefined();
  });

  it("asks once with the system prompt and schema, then destroys the session", async () => {
    const { api, session, created } = fakeApi("available");
    await expect(runBuiltin(request, api)).resolves.toEqual({ explanations: [] });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ initialPrompts: [{ role: "system", content: "sys" }] });
    expect(session.prompt).toHaveBeenCalledWith(
      "usr",
      expect.objectContaining({ responseConstraint: { type: "object" } }),
    );
    expect(session.destroy).toHaveBeenCalledTimes(1);
  });

  it("asks the model for the reply language", async () => {
    const { api, created } = fakeApi("available");
    await runBuiltin({ ...request, language: "fr" }, api);
    expect(created[0]).toMatchObject({ expectedOutputs: [{ type: "text", languages: ["fr"] }] });
  });

  it("never starts a download from a request", async () => {
    const { api, created } = fakeApi("downloadable");
    await expect(runBuiltin(request, api)).rejects.toMatchObject({ code: "needs_download" });
    expect(created).toHaveLength(0);
  });

  it("reports an unsupported device, bad JSON, and a full context window", async () => {
    await expect(runBuiltin(request, fakeApi("unavailable").api)).rejects.toMatchObject({
      code: "unavailable",
    });
    await expect(runBuiltin(request, fakeApi("available", "not json").api)).rejects.toMatchObject({
      code: "bad_output",
    });
    const quota = Object.assign(new Error("full"), { name: "QuotaExceededError" });
    const { api, session } = fakeApi("available", quota);
    await expect(runBuiltin(request, api)).rejects.toMatchObject({ code: "bad_request" });
    expect(session.destroy).toHaveBeenCalledTimes(1);
  });

  it("maps a cancel and a timeout", async () => {
    const controller = new AbortController();
    const hang: BuiltinApi = {
      availability: () => Promise.resolve("available"),
      create: () =>
        Promise.resolve({
          prompt: (_input, options) =>
            new Promise((_resolve, reject) => {
              options?.signal?.addEventListener("abort", () =>
                reject(new DOMException("aborted", "AbortError")),
              );
            }),
          destroy: () => undefined,
        }),
    };
    const cancelled = runBuiltin({ ...request, signal: controller.signal }, hang);
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ code: "cancelled" });
    await expect(runBuiltin({ ...request, timeoutMs: 20 }, hang)).rejects.toMatchObject({
      code: "timeout",
    });
  });

  it("prepares the model and reports download progress", async () => {
    const progress: number[] = [];
    const api: BuiltinApi = {
      availability: () => Promise.resolve("downloadable"),
      create: (options) => {
        const target = new EventTarget();
        options.monitor?.(target);
        target.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 0.5 }));
        return Promise.resolve({ prompt: () => Promise.resolve(""), destroy: () => undefined });
      },
    };
    await expect(prepareBuiltin((value) => progress.push(value), api)).resolves.toBe("available");
    expect(progress).toEqual([0.5]);
    expect(availabilityError("available")).toBeNull();
  });

  it("answers the explain interface and picks the ranked schema", async () => {
    const plain = fakeApi("available");
    const client = createBuiltinClient(1000, plain.api);
    const signal = new AbortController().signal;
    await expect(client.explain({ system: "s", user: "u" }, signal)).resolves.toEqual({
      ok: true,
      result: { explanations: [] },
    });
    expect(plain.session.prompt).toHaveBeenCalledWith(
      "u",
      expect.objectContaining({ responseConstraint: OUTPUT_JSON_SCHEMA }),
    );
    await client.explain({ system: "s", user: "u", ranked: true }, signal);
    expect(plain.session.prompt).toHaveBeenLastCalledWith(
      "u",
      expect.objectContaining({ responseConstraint: RANKED_OUTPUT_JSON_SCHEMA }),
    );
    const failed = await createBuiltinClient(1000, fakeApi("unavailable").api).explain(
      { system: "s", user: "u" },
      signal,
    );
    expect(failed).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});
