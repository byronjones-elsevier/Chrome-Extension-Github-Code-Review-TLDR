import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_EXCLUDE_GLOBS,
  DEFAULT_SETTINGS,
  builtinProvider,
  hostOf,
  normalizeBaseUrl,
  originPattern,
  parseSettings,
  providerErrors,
  validateSettings,
} from "../../src/shared/settings";
import { pageSettings } from "../../src/shared/page-settings";

const provider = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Work Claude",
  kind: "anthropic",
  baseUrl: "https://api.anthropic.com",
  model: "claude-sonnet-5-5",
  extraHeaders: {},
  maxOutputTokens: 2048,
  temperature: 0.2,
  keyPersistence: "persistent",
};

describe("defaults match the spec (REQ-CFG-4)", () => {
  const spec = readFileSync("ENGINEERING.md", "utf8");
  const schema = spec.slice(spec.indexOf("### 3.1 Settings schema"), spec.indexOf("### 3.2"));

  it("lists the same exclude globs", () => {
    const block = /Default `excludeGlobs`:\n\n```text\n([\s\S]*?)```/.exec(schema)?.[1] ?? "";
    expect(block.trim().split("\n")).toEqual([...DEFAULT_EXCLUDE_GLOBS]);
  });

  it.each([
    ["consentMode", 'default "ask"', DEFAULT_SETTINGS.privacy.consentMode, "ask"],
    ["redactSecrets", "default true", DEFAULT_SETTINGS.privacy.redactSecrets, true],
    ["includePrTitle", "default true", DEFAULT_SETTINGS.privacy.includePrTitle, true],
    ["includePrDescription", "default false", DEFAULT_SETTINGS.privacy.includePrDescription, false],
    ["confirmAboveTokens", "default 50000", DEFAULT_SETTINGS.privacy.confirmAboveTokens, 50000],
    ["contextLines", "default 3, range 0..10", DEFAULT_SETTINGS.diff.contextLines, 3],
    ["language", 'default "auto"', DEFAULT_SETTINGS.explain.language, "auto"],
    ["detail", 'default "standard"', DEFAULT_SETTINGS.explain.detail, "standard"],
    ["concurrency", "default 3, range 1..8", DEFAULT_SETTINGS.limits.concurrency, 3],
    [
      "requestTimeoutMs",
      "default 90000, 5000..300000",
      DEFAULT_SETTINGS.limits.requestTimeoutMs,
      90000,
    ],
    [
      "maxInputTokensPerRequest",
      "default 24000, 2000..200000",
      DEFAULT_SETTINGS.limits.maxInputTokensPerRequest,
      24000,
    ],
    ["maxSectionsPerRun", "default 200, 1..1000", DEFAULT_SETTINGS.limits.maxSectionsPerRun, 200],
    [
      "builtinSectionsPerRequest",
      "default 2, 1..20",
      DEFAULT_SETTINGS.limits.builtinSectionsPerRequest,
      2,
    ],
  ])("%s is documented as %s", (_name, text, actual, expected) => {
    expect(schema).toContain(text);
    expect(actual).toBe(expected);
  });

  it("has no providers and no active provider by default", () => {
    expect(DEFAULT_SETTINGS.providers).toEqual([]);
    expect(DEFAULT_SETTINGS.activeProviderId).toBeNull();
    expect(Object.values(DEFAULT_SETTINGS.filters).every(Boolean)).toBe(true);
  });
});

describe("normalizeBaseUrl (section 3.2)", () => {
  it.each([
    ["https://api.openai.com/v1/", "https://api.openai.com/v1"],
    ["https://gateway.corp.example", "https://gateway.corp.example"],
    ["http://localhost:11434/v1", "http://localhost:11434/v1"],
    ["http://127.0.0.1:8080", "http://127.0.0.1:8080"],
  ])("accepts %s", (input, expected) => {
    expect(normalizeBaseUrl(input)).toBe(expected);
  });

  it.each([
    "http://example.com",
    "ftp://example.com",
    "https://user:pw@example.com",
    "https://example.com/v1?x=1",
    "https://example.com/v1#frag",
    "https://example.com?",
    "not a url",
    "",
  ])("rejects %s", (input) => {
    expect(normalizeBaseUrl(input)).toBeNull();
  });

  it("builds a permission pattern without the port", () => {
    expect(originPattern("http://localhost:11434/v1")).toBe("http://localhost/*");
    expect(originPattern("https://api.openai.com/v1")).toBe("https://api.openai.com/*");
  });
});

describe("provider validation (section 3.2)", () => {
  it("accepts a valid provider", () => {
    expect(providerErrors(provider)).toEqual({});
  });

  it.each([
    [
      "baseUrl",
      { baseUrl: "http://example.com" },
      "Enter a valid https URL (http is allowed only for localhost).",
    ],
    [
      "baseUrl",
      { baseUrl: "https://example.com/" },
      "Enter a valid https URL (http is allowed only for localhost).",
    ],
    ["model", { model: "two words" }, "Enter a model name."],
    ["model", { model: "" }, "Enter a model name."],
    ["name", { name: "" }, "Enter a unique name (1 to 60 characters)."],
    ["name", { name: "x".repeat(61) }, "Enter a unique name (1 to 60 characters)."],
    ["extraHeaders", { extraHeaders: { Authorization: "x" } }, "Header name not allowed."],
    ["extraHeaders", { extraHeaders: { "X-API-KEY": "x" } }, "Header name not allowed."],
    ["extraHeaders", { extraHeaders: { Cookie: "x" } }, "Header name not allowed."],
    ["extraHeaders", { extraHeaders: { "bad name": "x" } }, "Header name not allowed."],
    ["extraHeaders", { extraHeaders: { "X-Team": "a\nb" } }, "Header name not allowed."],
    ["maxOutputTokens", { maxOutputTokens: 100 }, "Enter a whole number from 256 to 16000."],
    ["maxOutputTokens", { maxOutputTokens: 2000.5 }, "Enter a whole number from 256 to 16000."],
    ["temperature", { temperature: 1.5 }, "Enter a number from 0 to 1."],
  ])("rejects %s", (field, patch, message) => {
    expect(providerErrors({ ...provider, ...patch })[field]).toBe(message);
  });

  it("allows custom headers for corporate gateways (REQ-SEC-9)", () => {
    expect(providerErrors({ ...provider, extraHeaders: { "X-Team": "platform" } })).toEqual({});
  });

  it.each(["api-key", "X-Goog-Api-Key", "X-Auth-Token", "Proxy-Authorization", "x-secret"])(
    "rejects the credential-bearing header %s",
    (name) => {
      expect(providerErrors({ ...provider, extraHeaders: { [name]: "v" } })["extraHeaders"]).toBe(
        "Header name not allowed.",
      );
    },
  );
});

describe("parseSettings (REQ-CFG-1, REQ-CFG-2)", () => {
  it("returns defaults for nothing stored", () => {
    expect(parseSettings(undefined)).toEqual({ settings: DEFAULT_SETTINGS, invalidKeys: [] });
  });

  it("falls back for the invalid key only and names it without values", () => {
    const result = parseSettings({
      filters: { formatting: false },
      diff: { contextLines: 99 },
      limits: { concurrency: 2 },
    });
    expect(result.invalidKeys).toEqual(["diff"]);
    expect(result.settings.diff.contextLines).toBe(3);
    expect(result.settings.filters.formatting).toBe(false);
    expect(result.settings.filters.comment).toBe(true);
    expect(result.settings.limits.concurrency).toBe(2);
    expect(JSON.stringify(result.invalidKeys)).not.toContain("99");
  });

  it("drops an active provider id that no provider has", () => {
    const result = parseSettings({ providers: [provider], activeProviderId: "missing" });
    expect(result.settings.activeProviderId).toBeNull();
    expect(result.invalidKeys).toEqual(["activeProviderId"]);
  });

  it("rejects duplicate provider names", () => {
    const second = { ...provider, id: "22222222-2222-4222-8222-222222222222" };
    expect(parseSettings({ providers: [provider, second] }).invalidKeys).toEqual(["providers"]);
  });

  it("treats a non-object as invalid", () => {
    expect(parseSettings("nope").invalidKeys).toEqual(["settings"]);
  });

  it("validateSettings is strict for imports", () => {
    expect(validateSettings({ schemaVersion: 1, diff: { contextLines: -1 } })).toEqual({
      ok: false,
      keys: ["diff"],
      fields: ["diff.contextLines"],
    });
    expect(validateSettings({ schemaVersion: 1, diff: { contextLines: 5 } }).ok).toBe(true);
  });

  it("validateSettings rejects null, unrelated objects, and other versions", () => {
    expect(validateSettings(null).ok).toBe(false);
    expect(validateSettings([]).ok).toBe(false);
    expect(validateSettings({ hello: "world" })).toMatchObject({
      ok: false,
      keys: ["schemaVersion"],
    });
    expect(validateSettings({ schemaVersion: 2 }).ok).toBe(false);
  });

  it("names the invalid field for a limit", () => {
    const result = validateSettings({ schemaVersion: 1, limits: { requestTimeoutMs: 4999 } });
    expect(result).toMatchObject({ ok: false, fields: ["limits.requestTimeoutMs"] });
  });
});

describe("pageSettings", () => {
  it("maps movesAndRenames to both filters and carries no provider data", () => {
    const parsed = parseSettings({
      providers: [provider],
      activeProviderId: provider.id,
      filters: { movesAndRenames: false },
      diff: { contextLines: 5 },
    }).settings;
    const page = pageSettings(parsed);
    expect(page.filters).toEqual({
      formatting: true,
      comment: true,
      importReorder: true,
      moves: false,
      renames: false,
    });
    expect(page.contextLines).toBe(5);
    expect(JSON.stringify(page)).not.toContain("anthropic");
  });
});

describe("Chrome built-in provider", () => {
  const builtin = builtinProvider("22222222-2222-4222-8222-222222222222", "Chrome built-in model");

  it("is valid with no address and shows this device as its host", () => {
    const checked = validateSettings({ ...DEFAULT_SETTINGS, providers: [builtin] });
    expect(checked.ok).toBe(true);
    expect(hostOf(builtin)).toBe("this device");
  });

  it("is invalid with an address, and a remote provider is invalid without one", () => {
    expect(
      validateSettings({
        ...DEFAULT_SETTINGS,
        providers: [{ ...builtin, baseUrl: "https://example.com" }],
      }).ok,
    ).toBe(false);
    expect(
      validateSettings({ ...DEFAULT_SETTINGS, providers: [{ ...provider, baseUrl: "" }] }).ok,
    ).toBe(false);
  });
});
