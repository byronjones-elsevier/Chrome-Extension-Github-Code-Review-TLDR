import { describe, expect, it, vi } from "vitest";
import { createCache, type EntryStore } from "../../src/background/cache";
import { attachLlmPort, runExplain, type PortLike } from "../../src/background/explain";
import { retryAfterMs } from "../../src/background/llm";
import { BACKOFF_MS, withRetry } from "../../src/background/retry";
import { sha256Hex } from "../../src/core/hash";
import { endOnce, grantOnce, setRepoConsent } from "../../src/shared/consent";
import { defaultSettings, type Provider } from "../../src/shared/settings";
import { saveSettings, storeKey, type AreaLike, type Areas } from "../../src/shared/storage";
import type { LlmResult } from "../../src/background/llm";
import { llmError } from "../../src/background/errors";

function fakeArea(): AreaLike {
  const data: Record<string, unknown> = {};
  return {
    get: (key) => Promise.resolve(key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: (items) => {
      Object.assign(data, structuredClone(items));
      return Promise.resolve();
    },
  };
}

const provider: Provider = {
  id: "p1",
  name: "Claude",
  kind: "anthropic",
  baseUrl: "https://api.anthropic.com",
  model: "m",
  extraHeaders: {},
  maxOutputTokens: 2048,
  temperature: 0.2,
  keyPersistence: "persistent",
};

async function setup(consent: "ask" | "allow" | "deny", errorDetails = false): Promise<Areas> {
  const areas: Areas = { local: fakeArea(), session: fakeArea() };
  const settings = defaultSettings();
  settings.providers = [provider];
  settings.activeProviderId = "p1";
  settings.privacy.consentMode = consent;
  settings.explain.errorDetails = errorDetails;
  await saveSettings(areas, settings);
  await storeKey(areas, "p1", "persistent", "sk-secret");
  return areas;
}

const ENDPOINT = await sha256Hex("https://api.anthropic.com");
const message = {
  type: "explain" as const,
  requestId: "r1",
  providerId: "p1",
  endpoint: ENDPOINT,
  dialogId: "aaaaaaaa-1111",
  repo: "o/r",
  system: "s",
  user: "u",
  schemaName: "report_explanations" as const,
};
const SCOPE = "7:aaaaaaaa-1111";
const reply = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
const toolReply = reply({
  content: [{ type: "tool_use", input: { explanations: [{ sectionId: "a" }] } }],
});

describe("runExplain: the worker enforces consent (REQ-SEC-1)", () => {
  it.each(["ask", "deny"] as const)(
    "refuses without a request when consent is %s",
    async (mode) => {
      const fetchImpl = vi.fn();
      const result = await runExplain(message, new AbortController().signal, {
        extensionId: "abc",
        areas: await setup(mode),
        hasPermission: () => Promise.resolve(true),
        fetchImpl,
      });
      expect(result).toMatchObject({ ok: false, error: { code: "no_consent" } });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("honors a repository decision and a one-time grant under 'ask' (section 7.2)", async () => {
    const areas = await setup("ask");
    const deps = {
      extensionId: "abc",
      areas,
      hasPermission: () => Promise.resolve(true),
      fetchImpl: vi.fn(() => Promise.resolve(toolReply.clone())),
    };
    const signal = new AbortController().signal;
    const run = (m: typeof message) => runExplain(m, signal, deps, 7);
    expect(await run(message)).toMatchObject({
      error: { code: "no_consent" },
    });
    await grantOnce(areas, SCOPE, "o/r");
    expect((await run(message)).ok).toBe(true);
    // Another tab or another dialog in the same tab is not covered by the grant.
    expect(await runExplain(message, signal, deps, 8)).toMatchObject({ ok: false });
    expect(await run({ ...message, dialogId: "bbbbbbbb-2222" })).toMatchObject({ ok: false });
    await endOnce(areas, SCOPE, "o/r");
    expect(await run(message)).toMatchObject({ ok: false });
    await setRepoConsent(areas, "o/r", "allow");
    expect((await run(message)).ok).toBe(true);
    expect(await run({ ...message, repo: "o/other" })).toMatchObject({ ok: false });
  });

  it("refuses to send to an endpoint other than the one the owner approved", async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(toolReply.clone()));
    const result = await runExplain(
      { ...message, endpoint: await sha256Hex("https://api.anthropic.com.evil.example") },
      new AbortController().signal,
      {
        extensionId: "abc",
        areas: await setup("allow"),
        hasPermission: () => Promise.resolve(true),
        fetchImpl,
      },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "endpoint_changed" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("calls the provider with the forced tool when allowed", async () => {
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
      void init;
      return Promise.resolve(toolReply.clone());
    });
    const result = await runExplain(message, new AbortController().signal, {
      extensionId: "abc",
      areas: await setup("allow"),
      hasPermission: () => Promise.resolve(true),
      fetchImpl,
    });
    expect(result).toEqual({ ok: true, result: { explanations: [{ sectionId: "a" }] } });
    const body = JSON.parse((fetchImpl.mock.calls[0]?.[1] as RequestInit).body as string);
    expect(body.tool_choice).toEqual({ type: "tool", name: "report_explanations" });
  });

  it("sends the overview or overview-and-ratings schema for the second pass", async () => {
    const schemaFor = async (synthesis?: "overview" | "ranked") => {
      const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
        void init;
        return Promise.resolve(toolReply.clone());
      });
      await runExplain(
        { ...message, ...(synthesis === undefined ? {} : { synthesis }) },
        new AbortController().signal,
        {
          extensionId: "abc",
          areas: await setup("allow"),
          hasPermission: () => Promise.resolve(true),
          fetchImpl,
        },
      );
      const body = JSON.parse((fetchImpl.mock.calls[0]?.[1] as RequestInit).body as string);
      return Object.keys(body.tools[0].input_schema.properties);
    };
    expect(await schemaFor()).toEqual(["explanations"]);
    expect(await schemaFor("overview")).toEqual(["overview"]);
    expect(await schemaFor("ranked")).toEqual(["overview", "sections"]);
  });

  it("returns the call and reply of a failure only when the owner turned details on", async () => {
    const failing = (): Promise<Response> =>
      Promise.resolve(new Response('{"error":"nope"}', { status: 400 }));
    const ask = async (errorDetails: boolean) =>
      runExplain(message, new AbortController().signal, {
        extensionId: "abc",
        areas: await setup("allow", errorDetails),
        hasPermission: () => Promise.resolve(true),
        fetchImpl: vi.fn(failing),
      });
    const on = await ask(true);
    expect(on).toMatchObject({ ok: false, error: { code: "bad_request" } });
    const detail = on.ok ? "" : (on.detail ?? "");
    expect(detail).toContain("HTTP 400");
    expect(detail).toContain("x-api-key: ***");
    expect(detail).not.toContain("sk-secret");
    expect(await ask(false)).not.toHaveProperty("detail");
  });

  it("sends the ranking schema, with a required priority, only when the page asks for ranking", async () => {
    const send = async (ranked: boolean): Promise<string> => {
      const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
        void init;
        return Promise.resolve(toolReply.clone());
      });
      await runExplain(
        { ...message, ...(ranked ? { ranked: true } : {}) },
        new AbortController().signal,
        {
          extensionId: "abc",
          areas: await setup("allow"),
          hasPermission: () => Promise.resolve(true),
          fetchImpl,
        },
      );
      return (fetchImpl.mock.calls[0]?.[1] as RequestInit).body as string;
    };
    expect(await send(false)).not.toContain('"priority"');
    expect(await send(true)).toContain('"priority"');
  });

  it("refuses an origin that is not granted, an unknown provider, and an oversized prompt", async () => {
    const base = { extensionId: "abc", areas: await setup("allow"), fetchImpl: vi.fn() };
    expect(
      await runExplain(message, new AbortController().signal, {
        ...base,
        hasPermission: () => Promise.resolve(false),
      }),
    ).toMatchObject({ error: { code: "no_permission" } });
    expect(
      await runExplain({ ...message, providerId: "zz" }, new AbortController().signal, {
        ...base,
        hasPermission: () => Promise.resolve(true),
      }),
    ).toMatchObject({ error: { code: "no_provider" } });
    expect(
      await runExplain({ ...message, user: "x".repeat(200_000) }, new AbortController().signal, {
        ...base,
        hasPermission: () => Promise.resolve(true),
      }),
    ).toMatchObject({ error: { code: "bad_request" } });
    expect(base.fetchImpl).not.toHaveBeenCalled();
  });
});

describe("withRetry (section 3.3)", () => {
  const fail = (code: "rate_limit" | "server" | "auth", retryAfterMs?: number): LlmResult => ({
    ok: false,
    error: llmError(code, { providerName: "C", host: "h" }),
    durationMs: 1,
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  });
  const ok: LlmResult = { ok: true, value: 1, durationMs: 1, format: "json_schema" };

  it("retries 429 and 5xx with backoff, then succeeds", async () => {
    const waits: number[] = [];
    const results = [fail("rate_limit"), fail("server"), ok];
    const result = await withRetry(() => Promise.resolve(results.shift()!), {
      signal: new AbortController().signal,
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });
    expect(result.ok).toBe(true);
    expect(waits).toEqual([1000, 2000]);
  });

  it("honors Retry-After and gives up after three retries", async () => {
    const waits: number[] = [];
    let calls = 0;
    const result = await withRetry(
      () => {
        calls += 1;
        return Promise.resolve(fail("rate_limit", 7000));
      },
      {
        signal: new AbortController().signal,
        sleep: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      },
    );
    expect(result.ok).toBe(false);
    expect(calls).toBe(BACKOFF_MS.length + 1);
    expect(waits).toEqual([7000, 7000, 7000]);
  });

  it("does not retry auth errors or after a cancel", async () => {
    let calls = 0;
    await withRetry(() => (calls++, Promise.resolve(fail("auth"))), {
      signal: new AbortController().signal,
      sleep: () => Promise.resolve(),
    });
    expect(calls).toBe(1);
    const controller = new AbortController();
    controller.abort();
    calls = 0;
    await withRetry(() => (calls++, Promise.resolve(fail("server"))), {
      signal: controller.signal,
    });
    expect(calls).toBe(1);
  });

  it("parses Retry-After seconds and dates, capped at 30 s", () => {
    expect(retryAfterMs("5")).toBe(5000);
    expect(retryAfterMs("120")).toBe(30_000);
    expect(retryAfterMs(null)).toBeUndefined();
    expect(retryAfterMs("soon")).toBeUndefined();
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4000)).toBe(6000);
  });
});

describe("attachLlmPort", () => {
  function fakePort(url = "https://github.com/o/r/pull/1", id = "abc") {
    let onMessage: (m: unknown) => void = () => {};
    let onDisconnect: () => void = () => {};
    const posted: unknown[] = [];
    const port: PortLike = {
      name: "llm",
      sender: { id, url },
      postMessage: (m) => posted.push(m),
      onMessage: { addListener: (l) => (onMessage = l) },
      onDisconnect: { addListener: (l) => (onDisconnect = l) },
    };
    return { port, posted, send: (m: unknown) => onMessage(m), disconnect: () => onDisconnect() };
  }

  it("answers ping and ignores malformed messages", async () => {
    const f = fakePort();
    attachLlmPort(f.port, {
      extensionId: "abc",
      areas: await setup("allow"),
      hasPermission: () => Promise.resolve(true),
    });
    f.send({ type: "ping" });
    f.send({ type: "explain", requestId: 5 });
    expect(f.posted).toEqual([{ type: "pong" }]);
  });

  it("refuses a request from an optional site whose permission was revoked", async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(toolReply.clone()));
    let allowed = true;
    const f = fakePort("https://gitlab.com/g/p/-/merge_requests/1");
    attachLlmPort(f.port, {
      extensionId: "abc",
      areas: await setup("allow"),
      hasPermission: () => Promise.resolve(allowed),
      fetchImpl,
    });
    // The user revokes GitLab after this page opened; the next request is cut off.
    allowed = false;
    f.send(message);
    await vi.waitFor(() => expect(f.posted).toHaveLength(1));
    expect(f.posted[0]).toMatchObject({
      requestId: "r1",
      ok: false,
      error: { code: "site_not_allowed" },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("serves only this extension's github.com pages", async () => {
    const deps = {
      extensionId: "abc",
      areas: await setup("allow"),
      hasPermission: () => Promise.resolve(true),
    };
    for (const f of [
      fakePort("https://evil.example/", "abc"),
      fakePort("https://github.com/", "other"),
    ]) {
      attachLlmPort(f.port, deps);
      f.send({ type: "ping" });
      expect(f.posted).toEqual([]);
    }
  });

  it("aborts in-flight requests on cancel and on disconnect, posting nothing", async () => {
    const aborted: boolean[] = [];
    const fetchImpl = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted.push(true);
            reject(new Error("aborted"));
          });
        }),
    );
    const f = fakePort();
    attachLlmPort(f.port, {
      extensionId: "abc",
      areas: await setup("allow"),
      hasPermission: () => Promise.resolve(true),
      fetchImpl,
    });
    f.send(message);
    f.send({ ...message, requestId: "r2" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    f.send({ type: "cancel", requestId: "r1" });
    f.disconnect();
    await vi.waitFor(() => expect(aborted).toHaveLength(2));
    expect(f.posted).toEqual([]);
  });
});

describe("explanation cache (REQ-AI-7, section 4.5)", () => {
  function memoryStore(): EntryStore {
    const map = new Map<
      string,
      { value: { summary: string; category: "logic" }; lastUsed: number }
    >();
    return {
      getMany: (keys) =>
        Promise.resolve(
          new Map(keys.flatMap((k) => (map.has(k) ? [[k, map.get(k)!] as const] : []))),
        ),
      putMany: (entries) => {
        for (const [k, v] of entries) map.set(k, v as never);
        return Promise.resolve();
      },
      count: () => Promise.resolve(map.size),
      oldest: (limit) =>
        Promise.resolve(
          [...map.entries()]
            .sort((a, b) => a[1].lastUsed - b[1].lastUsed)
            .slice(0, limit)
            .map(([k]) => k),
        ),
      deleteMany: (keys) => {
        keys.forEach((k) => map.delete(k));
        return Promise.resolve();
      },
      clear: () => {
        map.clear();
        return Promise.resolve();
      },
    };
  }

  it("evicts the least recently used entries past the cap", async () => {
    let t = 0;
    const cache = createCache(memoryStore(), () => ++t, 3);
    const value = (n: number) => ({ summary: `s${n}`, category: "logic" as const });
    await cache.put({ a: value(1), b: value(2), c: value(3) });
    await cache.get(["a"]);
    await cache.put({ d: value(4) });
    expect(Object.keys(await cache.get(["a", "b", "c", "d"])).sort()).toEqual(["a", "c", "d"]);
  });

  it("clears everything", async () => {
    const cache = createCache(memoryStore());
    await cache.put({ a: { summary: "x", category: "logic" } });
    await cache.clear();
    expect(await cache.get(["a"])).toEqual({});
  });
});

describe("cache serialization", () => {
  it("does not let an earlier lookup undo a clear", async () => {
    const map = new Map<
      string,
      { value: { summary: string; category: "logic" }; lastUsed: number }
    >();
    map.set("a", { value: { summary: "x", category: "logic" }, lastUsed: 1 });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const store: EntryStore = {
      getMany: async (keys) => {
        const found = new Map(keys.flatMap((k) => (map.has(k) ? [[k, map.get(k)!] as const] : [])));
        await gate;
        return found;
      },
      putMany: (entries) => {
        for (const [k, v] of entries) map.set(k, v as never);
        return Promise.resolve();
      },
      count: () => Promise.resolve(map.size),
      oldest: () => Promise.resolve([]),
      deleteMany: () => Promise.resolve(),
      clear: () => {
        map.clear();
        return Promise.resolve();
      },
    };
    const cache = createCache(store);
    const read = cache.get(["a"]);
    const clear = cache.clear();
    release();
    await Promise.all([read, clear]);
    expect(map.size).toBe(0);
  });
});
