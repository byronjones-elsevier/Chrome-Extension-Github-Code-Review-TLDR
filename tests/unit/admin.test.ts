import { sha256Hex } from "../../src/core/hash";
import { describe, expect, it, vi } from "vitest";
import { handleAdminMessage, type AdminDeps } from "../../src/background/admin";
import { defaultSettings, type Provider } from "../../src/shared/settings";
import { saveSettings, storeKey, type AreaLike, type Areas } from "../../src/shared/storage";

const OPTIONS = "chrome-extension://abc/options.html";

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

async function deps(overrides: Partial<AdminDeps> = {}): Promise<AdminDeps> {
  const areas: Areas = { local: fakeArea(), session: fakeArea() };
  const settings = defaultSettings();
  settings.providers = [provider];
  settings.activeProviderId = "p1";
  settings.filters.formatting = false;
  await saveSettings(areas, settings);
  await storeKey(areas, "p1", "persistent", "sk-secret");
  return {
    extensionId: "abc",
    optionsUrl: OPTIONS,
    areas,
    hasPermission: () => Promise.resolve(true),
    storageRestricted: () => Promise.resolve(true),
    cache: {
      get: () => Promise.resolve({}),
      put: () => Promise.resolve(),
      clear: () => Promise.resolve(),
    },
    ...overrides,
  };
}

const page = { id: "abc", url: "https://github.com/o/r/pull/1", tab: { id: 7 } };
const FINGERPRINT = await sha256Hex("https://api.anthropic.com");
const DIALOG = "aaaaaaaa-1111";
const options = { id: "abc", url: OPTIONS };

describe("page messages", () => {
  it("serves the settings the page needs and nothing else", async () => {
    const reply = await handleAdminMessage({ type: "settings" }, page, await deps());
    const value = await reply;
    expect(value).toMatchObject({
      ok: true,
      settings: { filters: { formatting: false }, contextLines: 3 },
    });
    expect(JSON.stringify(value)).not.toContain("sk-secret");
    expect(JSON.stringify(value)).not.toContain("anthropic");
  });

  it("serves a page on an optional site only while its permission is held", async () => {
    const gitlab = { id: "abc", url: "https://gitlab.com/g/p/-/merge_requests/1", tab: { id: 7 } };
    const held = await handleAdminMessage({ type: "settings" }, gitlab, await deps());
    expect(held).toMatchObject({ ok: true });
    const revoked = await handleAdminMessage(
      { type: "settings" },
      gitlab,
      await deps({ hasPermission: () => Promise.resolve(false) }),
    );
    expect(revoked).toMatchObject({ ok: false, error: { code: "site_not_allowed" } });
    // GitHub needs no optional permission.
    const github = await handleAdminMessage(
      { type: "settings" },
      page,
      await deps({ hasPermission: () => Promise.resolve(false) }),
    );
    expect(github).toMatchObject({ ok: true });
  });

  it("lists providers without keys or URLs beyond the host", async () => {
    const value = await handleAdminMessage({ type: "providers" }, page, await deps());
    expect(value).toEqual({
      ok: true,
      active: {
        id: "p1",
        kind: "anthropic",
        maxOutputTokens: 2048,
        name: "Claude",
        model: "m",
        host: "api.anthropic.com",
        endpoint: FINGERPRINT,
      },
      all: [
        {
          id: "p1",
          kind: "anthropic",
          maxOutputTokens: 2048,
          name: "Claude",
          model: "m",
          host: "api.anthropic.com",
          endpoint: FINGERPRINT,
        },
      ],
    });
  });

  it("ignores senders that are not this extension's github.com pages", async () => {
    const d = await deps();
    expect(handleAdminMessage({ type: "settings" }, { id: "other", url: page.url }, d)).toBeNull();
    expect(
      handleAdminMessage({ type: "settings" }, { id: "abc", url: "https://evil.example/" }, d),
    ).toBeNull();
    expect(handleAdminMessage({ type: "settings" }, { id: "abc" }, d)).toBeNull();
  });
});

describe("admin messages", () => {
  it("serves key operations only to the options page", async () => {
    const d = await deps();
    expect(handleAdminMessage({ type: "keyStatus" }, page, d)).toBeNull();
    expect(
      handleAdminMessage(
        { type: "setKey", providerId: "p1", persistence: "session", key: "x" },
        page,
        d,
      ),
    ).toBeNull();
    expect(
      handleAdminMessage(
        { type: "keyStatus" },
        { id: "abc", url: "chrome-extension://abc/other.html" },
        d,
      ),
    ).toBeNull();
    expect(await handleAdminMessage({ type: "keyStatus" }, options, d)).toEqual({
      ok: true,
      status: { p1: true },
    });
  });

  it("sets, moves, and deletes keys", async () => {
    const d = await deps();
    await handleAdminMessage(
      { type: "setKey", providerId: "p1", persistence: "session" },
      options,
      d,
    );
    expect(await handleAdminMessage({ type: "keyStatus" }, options, d)).toEqual({
      ok: true,
      status: { p1: true },
    });
    await handleAdminMessage({ type: "deleteKey", providerId: "p1" }, options, d);
    expect(await handleAdminMessage({ type: "keyStatus" }, options, d)).toEqual({
      ok: true,
      status: {},
    });
  });

  it("rejects malformed messages", async () => {
    const d = await deps();
    expect(
      handleAdminMessage({ type: "setKey", providerId: "", persistence: "x" }, options, d),
    ).toBeNull();
    expect(handleAdminMessage({ type: "nope" }, options, d)).toBeNull();
    expect(handleAdminMessage("text", options, d)).toBeNull();
  });
});

const anthropicText = (): Response =>
  new Response(JSON.stringify({ content: [{ type: "text", text: "OK" }] }));
const anthropicTool = (input: unknown): Response =>
  new Response(JSON.stringify({ content: [{ type: "tool_use", input }] }));
const chat = (content: string): Response =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }));
const rejected = (): Response => new Response("response_format is not supported", { status: 400 });

async function localDeps(fetchImpl: NonNullable<AdminDeps["fetchImpl"]>): Promise<AdminDeps> {
  const d = await deps({ fetchImpl });
  const settings = defaultSettings();
  settings.providers = [
    { ...provider, kind: "openai-compatible", baseUrl: "http://localhost:11434/v1" },
  ];
  settings.activeProviderId = "p1";
  await saveSettings(d.areas, settings);
  return d;
}

describe("testConnection (REQ-PROV-4)", () => {
  it("sends a fixed prompt with the stored key and reports latency", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(anthropicText())
      .mockResolvedValueOnce(anthropicTool({ status: "ok" }));
    const d = await deps({ fetchImpl });
    const result = await handleAdminMessage(
      { type: "testConnection", providerId: "p1" },
      options,
      d,
    );
    expect(result).toMatchObject({ ok: true, structured: { ok: true, format: "json_schema" } });
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("sk-secret");
    const body = JSON.parse(init.body as string) as {
      system: string;
      messages: { content: string }[];
    };
    expect(body.messages[0]?.content).toBe("Reply with the single word OK.");
    expect(JSON.stringify(result)).not.toContain("sk-secret");
  });

  it("names the format a local server accepts after it refuses the first two", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(chat("OK"))
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(chat('```json\n{"status":"ok"}\n```'));
    const result = await handleAdminMessage(
      { type: "testConnection", providerId: "p1" },
      options,
      await localDeps(fetchImpl),
    );
    expect(result).toMatchObject({ ok: true, structured: { ok: true, format: "prompt" } });
  });

  it("still connects but warns when the reply is not usable JSON", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(chat("OK"))
      .mockResolvedValueOnce(chat("Sure, here you go!"));
    const result = await handleAdminMessage(
      { type: "testConnection", providerId: "p1" },
      options,
      await localDeps(fetchImpl),
    );
    expect(result).toMatchObject({ ok: true, structured: { ok: false } });
  });

  it("warns when the JSON adds a property the schema forbids", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(chat("OK"))
      .mockResolvedValueOnce(chat('{"status":"ok","extra":1}'));
    const result = await handleAdminMessage(
      { type: "testConnection", providerId: "p1" },
      options,
      await localDeps(fetchImpl),
    );
    expect(result).toMatchObject({ ok: true, structured: { ok: false } });
  });

  it("warns when the JSON has the wrong shape", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(chat("OK"))
      .mockResolvedValueOnce(chat('{"result":"fine"}'));
    const result = await handleAdminMessage(
      { type: "testConnection", providerId: "p1" },
      options,
      await localDeps(fetchImpl),
    );
    expect(result).toMatchObject({ ok: true, structured: { ok: false } });
  });

  it("reports a missing permission without calling the provider (REQ-PROV-3)", async () => {
    const fetchImpl = vi.fn();
    const d = await deps({ fetchImpl, hasPermission: () => Promise.resolve(false) });
    const result = await handleAdminMessage(
      { type: "testConnection", providerId: "p1" },
      options,
      d,
    );
    expect(result).toEqual({
      ok: false,
      error: {
        code: "no_permission",
        message: "Permission needed for api.anthropic.com. Open settings and re-save the provider.",
      },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports an unknown provider", async () => {
    const result = await handleAdminMessage(
      { type: "testConnection", providerId: "zzz" },
      options,
      await deps(),
    );
    expect(result).toMatchObject({ ok: false, error: { code: "no_provider" } });
  });
});

describe("review fixes", () => {
  it("switches the active provider from a page and rejects unknown ids", async () => {
    const d = await deps();
    expect(
      await handleAdminMessage({ type: "setActiveProvider", providerId: "p1" }, page, d),
    ).toEqual({
      ok: true,
    });
    const bad = await handleAdminMessage({ type: "setActiveProvider", providerId: "zz" }, page, d);
    expect(bad).toMatchObject({ ok: false, error: { code: "no_provider" } });
  });

  it("refuses to save a persistent key when storage is not restricted, but allows a session key", async () => {
    const d = await deps({ storageRestricted: () => Promise.resolve(false) });
    const persistent = await handleAdminMessage(
      { type: "setKey", providerId: "p1", key: "sk-new", persistence: "persistent" },
      options,
      d,
    );
    expect(persistent).toMatchObject({ ok: false, error: { code: "storage_unrestricted" } });
    const session = await handleAdminMessage(
      { type: "setKey", providerId: "p1", key: "sk-new", persistence: "session" },
      options,
      d,
    );
    expect(session).toEqual({ ok: true });
  });
});

describe("consent messages", () => {
  it("reports, sets, ends, lists, and removes consent", async () => {
    const d = await deps();
    const settings = (await import("../../src/shared/storage")).loadSettings;
    const loaded = (await settings(d.areas)).settings;
    loaded.privacy.consentMode = "ask";
    await (await import("../../src/shared/storage")).saveSettings(d.areas, loaded);
    const ask = { type: "consentStatus", repo: "o/r", dialogId: DIALOG };
    expect(await handleAdminMessage(ask, page, d)).toEqual({ ok: true, state: "ask" });
    await handleAdminMessage(
      { type: "setConsent", repo: "o/r", dialogId: DIALOG, decision: "once" },
      page,
      d,
    );
    expect(await handleAdminMessage(ask, page, d)).toEqual({ ok: true, state: "granted" });
    // A different tab asking about the same repository is still asked.
    expect(await handleAdminMessage(ask, { ...page, tab: { id: 8 } }, d)).toEqual({
      ok: true,
      state: "ask",
    });
    await handleAdminMessage({ type: "endConsent", repo: "o/r", dialogId: DIALOG }, page, d);
    expect(await handleAdminMessage(ask, page, d)).toEqual({ ok: true, state: "ask" });
    await handleAdminMessage(
      { type: "setConsent", repo: "o/r", dialogId: DIALOG, decision: "always" },
      page,
      d,
    );
    expect(await handleAdminMessage({ type: "listConsent" }, options, d)).toEqual({
      ok: true,
      repos: { "o/r": "allow" },
    });
    await handleAdminMessage({ type: "removeConsent", repo: "o/r" }, options, d);
    expect(await handleAdminMessage(ask, page, d)).toEqual({ ok: true, state: "ask" });
  });

  it("lets only the options page list or remove consent, and rejects bad repository names", async () => {
    const d = await deps();
    expect(handleAdminMessage({ type: "listConsent" }, page, d)).toBeNull();
    expect(handleAdminMessage({ type: "removeConsent", repo: "o/r" }, page, d)).toBeNull();
    expect(
      handleAdminMessage(
        { type: "setConsent", repo: "x y", dialogId: DIALOG, decision: "once" },
        page,
        d,
      ),
    ).toBeNull();
    expect(
      handleAdminMessage(
        { type: "consentStatus", repo: "o/r", dialogId: DIALOG },
        { id: "abc", url: "https://evil.example/" },
        d,
      ),
    ).toBeNull();
  });
});
