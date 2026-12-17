import { describe, expect, it } from "vitest";
import type { AreaLike, Areas } from "../../src/shared/storage";
import {
  deleteKey,
  keyStatus,
  loadSettings,
  readKey,
  saveSettings,
  storeKey,
} from "../../src/shared/storage";
import { defaultSettings, type Provider } from "../../src/shared/settings";

function fakeArea(): AreaLike & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: (key) => Promise.resolve(key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: (items) => {
      Object.assign(data, structuredClone(items));
      return Promise.resolve();
    },
  };
}

function setup(): {
  areas: Areas;
  local: ReturnType<typeof fakeArea>;
  session: ReturnType<typeof fakeArea>;
} {
  const local = fakeArea();
  const session = fakeArea();
  return { areas: { local, session }, local, session };
}

const provider = (keyPersistence: Provider["keyPersistence"]): Provider => ({
  id: "p1",
  name: "P",
  kind: "anthropic",
  baseUrl: "https://api.anthropic.com",
  model: "m",
  extraHeaders: {},
  maxOutputTokens: 2048,
  temperature: 0.2,
  keyPersistence,
});

describe("settings storage", () => {
  it("round-trips and validates on load", async () => {
    const { areas, local } = setup();
    const settings = defaultSettings();
    settings.diff.contextLines = 6;
    await saveSettings(areas, settings);
    expect((await loadSettings(areas)).settings.diff.contextLines).toBe(6);
    local.data["settings"] = { diff: { contextLines: 50 } };
    const loaded = await loadSettings(areas);
    expect(loaded.invalidKeys).toEqual(["diff"]);
    expect(loaded.settings.diff.contextLines).toBe(3);
  });
});

describe("key custody (REQ-SEC-4, REQ-SEC-5)", () => {
  it("stores a persistent key in local storage only, apart from settings", async () => {
    const { areas, local, session } = setup();
    await storeKey(areas, "p1", "persistent", "sk-secret");
    expect(local.data["secrets"]).toEqual({ p1: "sk-secret" });
    expect(session.data["secrets"]).toBeUndefined();
    expect(await readKey(areas, provider("persistent"))).toBe("sk-secret");
  });

  it("stores a session key in session storage only", async () => {
    const { areas, local, session } = setup();
    await storeKey(areas, "p1", "session", "sk-secret");
    expect(session.data["secrets"]).toEqual({ p1: "sk-secret" });
    expect(local.data["secrets"] ?? {}).toEqual({});
    expect(await readKey(areas, provider("session"))).toBe("sk-secret");
    // A provider set to persistent does not see a session-only key.
    expect(await readKey(areas, provider("persistent"))).toBeUndefined();
  });

  it("moves an existing key when only the persistence changes", async () => {
    const { areas, local, session } = setup();
    await storeKey(areas, "p1", "persistent", "sk-secret");
    await storeKey(areas, "p1", "session");
    expect(local.data["secrets"]).toEqual({});
    expect(session.data["secrets"]).toEqual({ p1: "sk-secret" });
  });

  it("replaces and deletes keys, and reports status without values", async () => {
    const { areas } = setup();
    await storeKey(areas, "p1", "persistent", "one");
    await storeKey(areas, "p1", "persistent", "two");
    expect(await readKey(areas, provider("persistent"))).toBe("two");
    const status = await keyStatus(areas);
    expect(status).toEqual({ p1: true });
    expect(JSON.stringify(status)).not.toContain("two");
    await deleteKey(areas, "p1");
    expect(await keyStatus(areas)).toEqual({});
  });

  it("keeps keys out of the settings document", async () => {
    const { areas, local } = setup();
    await saveSettings(areas, defaultSettings());
    await storeKey(areas, "p1", "persistent", "sk-secret");
    expect(JSON.stringify(local.data["settings"])).not.toContain("sk-secret");
  });
});

describe("key mutations", () => {
  it("keeps the old key when the destination write fails", async () => {
    const { areas, local, session } = setup();
    await storeKey(areas, "p1", "persistent", "sk-old");
    session.set = () => Promise.reject(new Error("quota"));
    await expect(storeKey(areas, "p1", "session")).rejects.toThrow();
    expect(await readKey(areas, provider("persistent"))).toBe("sk-old");
    expect(local.data["secrets"]).toEqual({ p1: "sk-old" });
  });

  it("does not lose keys saved at the same time", async () => {
    const { areas } = setup();
    await Promise.all([
      storeKey(areas, "p1", "persistent", "k1"),
      storeKey(areas, "p2", "persistent", "k2"),
      storeKey(areas, "p3", "persistent", "k3"),
    ]);
    expect(await keyStatus(areas)).toEqual({ p1: true, p2: true, p3: true });
  });
});
