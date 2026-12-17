import { describe, expect, it } from "vitest";
import {
  consentFor,
  dialogScope,
  endOnce,
  grantOnce,
  loadRepoConsent,
  ONCE_TTL_MS,
  removeRepoConsent,
  repoKey,
  setRepoConsent,
} from "../../src/shared/consent";
import type { AreaLike, Areas } from "../../src/shared/storage";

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
const SCOPE = "7:aaaaaaaa-1111";
const areas = (): Areas => ({ local: fakeArea(), session: fakeArea() });

describe("consent (REQ-SEC-1, section 7.2)", () => {
  it("settings 'allow' and 'deny' apply to every repository", async () => {
    const a = areas();
    expect(await consentFor(a, "allow", "o/r", SCOPE)).toEqual({ state: "granted" });
    expect(await consentFor(a, "deny", "o/r", SCOPE)).toEqual({
      state: "denied",
      reason: "settings",
    });
  });

  it("asks until the owner decides, then remembers 'always' per repository", async () => {
    const a = areas();
    expect(await consentFor(a, "ask", "o/r", SCOPE)).toEqual({ state: "ask" });
    await setRepoConsent(a, "O/R", "allow");
    expect(await consentFor(a, "ask", "o/r", SCOPE)).toEqual({ state: "granted" });
    expect(await consentFor(a, "ask", "o/other", SCOPE)).toEqual({ state: "ask" });
    await removeRepoConsent(a, "o/r");
    expect(await consentFor(a, "ask", "o/r", SCOPE)).toEqual({ state: "ask" });
  });

  it("a stored deny blocks the repository", async () => {
    const a = areas();
    await setRepoConsent(a, "o/r", "deny");
    expect(await consentFor(a, "ask", "o/r", SCOPE)).toEqual({
      state: "denied",
      reason: "repository",
    });
  });

  it("'send once' lasts until it is ended or lapses", async () => {
    const a = areas();
    await grantOnce(a, SCOPE, "o/r", 1000);
    expect(await consentFor(a, "ask", "o/r", SCOPE, 2000)).toEqual({ state: "granted" });
    expect(await consentFor(a, "ask", "o/r", SCOPE, 1000 + ONCE_TTL_MS + 1)).toEqual({
      state: "ask",
    });
    await endOnce(a, SCOPE, "o/r", 2000);
    expect(await consentFor(a, "ask", "o/r", SCOPE, 2000)).toEqual({ state: "ask" });
  });

  it("scopes 'send once' to one dialog in one tab", async () => {
    const a = areas();
    await grantOnce(a, SCOPE, "o/r");
    expect(await consentFor(a, "ask", "o/r", "7:bbbbbbbb-2222")).toEqual({ state: "ask" });
    expect(await consentFor(a, "ask", "o/r", "8:aaaaaaaa-1111")).toEqual({ state: "ask" });
    expect(await consentFor(a, "ask", "o/r", null)).toEqual({ state: "ask" });
    await endOnce(a, "7:bbbbbbbb-2222", "o/r");
    expect(await consentFor(a, "ask", "o/r", SCOPE)).toEqual({ state: "granted" });
    await setRepoConsent(a, "o/r", "allow");
    expect(await consentFor(a, "ask", "o/r", "7:bbbbbbbb-2222")).toEqual({ state: "granted" });
  });

  it("builds a scope only from a tab id and a well-formed dialog id", () => {
    expect(dialogScope(7, "aaaaaaaa-1111")).toBe("7:aaaaaaaa-1111");
    expect(dialogScope(undefined, "aaaaaaaa-1111")).toBeNull();
    expect(dialogScope(7, "short")).toBeNull();
    expect(dialogScope(7, "has space in it!")).toBeNull();
  });

  it("keeps a one-time grant in session storage, not persistent storage", async () => {
    const a = areas();
    await grantOnce(a, SCOPE, "o/r");
    expect(await loadRepoConsent(a)).toEqual({});
    expect(await a.local.get("onceGrants")).toEqual({});
  });

  it("ignores malformed stored entries and bad repository names", async () => {
    const a = areas();
    await a.local.set({ repoConsent: { "o/r": "maybe", "bad name": "allow", "o/ok": "allow" } });
    expect(await loadRepoConsent(a)).toEqual({ "o/ok": "allow" });
    expect(repoKey("not a repo")).toBeNull();
    await expect(setRepoConsent(a, "not a repo", "allow")).rejects.toThrow();
    expect(await consentFor(a, "ask", "not a repo", SCOPE)).toMatchObject({ state: "denied" });
  });

  it("does not lose decisions written at the same time", async () => {
    const a = areas();
    await Promise.all([
      setRepoConsent(a, "o/a", "allow"),
      setRepoConsent(a, "o/b", "allow"),
      setRepoConsent(a, "o/c", "deny"),
    ]);
    expect(Object.keys(await loadRepoConsent(a)).sort()).toEqual(["o/a", "o/b", "o/c"]);
  });
});
