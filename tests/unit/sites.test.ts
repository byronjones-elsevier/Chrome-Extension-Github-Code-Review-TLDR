import { describe, expect, it, vi } from "vitest";
import {
  createSiteSync,
  scriptId,
  siteAllowed,
  syncSites,
  type SitesApi,
} from "../../src/background/sites";
import { gitlab } from "../../src/shared/forges/gitlab";
import { github } from "../../src/shared/forges/github";

function api(allowed: string[], registered: string[]): SitesApi & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    contains: (pattern) => Promise.resolve(allowed.includes(pattern)),
    registeredIds: () => Promise.resolve(registered),
    register: vi.fn((script) => {
      calls.push(`register ${script.id} ${script.matches.join(",")} ${script.js.join(",")}`);
      return Promise.resolve();
    }),
    unregister: vi.fn((ids) => {
      calls.push(`unregister ${ids.join(",")}`);
      return Promise.resolve();
    }),
  };
}

describe("syncSites (D-20)", () => {
  it("registers the content script for an allowed optional site", async () => {
    const fake = api([gitlab.originPattern], []);
    await syncSites(fake, "content.js");
    expect(fake.calls).toEqual([
      "register gfd-gitlab https://gitlab.com/*/-/merge_requests/* content.js",
    ]);
  });

  it("does nothing when the registration already matches the permission", async () => {
    const allowed = api([gitlab.originPattern], [scriptId(gitlab)]);
    await syncSites(allowed, "content.js");
    const denied = api([], []);
    await syncSites(denied, "content.js");
    expect([...allowed.calls, ...denied.calls]).toEqual([]);
  });

  it("removes the registration when the permission is gone", async () => {
    const fake = api([], [scriptId(gitlab)]);
    await syncSites(fake, "content.js");
    expect(fake.calls).toEqual(["unregister gfd-gitlab"]);
  });

  it("never registers GitHub, which the manifest already covers", async () => {
    const fake = api([github.originPattern, gitlab.originPattern], []);
    await syncSites(fake, "content.js");
    expect(fake.calls.some((call) => call.includes("gfd-github"))).toBe(false);
  });
});

describe("createSiteSync: one sync at a time (D-20)", () => {
  it("never lets an older sync undo a newer one", async () => {
    // The permission is read late, so an unserialized older call would see "revoked",
    // pause, and unregister after the newer call had registered.
    let allowed = false;
    const registered = new Set<string>();
    const gates: (() => void)[] = [];
    const fake: SitesApi = {
      contains: async () => {
        const seen = allowed;
        await new Promise<void>((resolve) => gates.push(resolve));
        return seen;
      },
      registeredIds: () => Promise.resolve([...registered]),
      register: (script) => {
        registered.add(script.id);
        return Promise.resolve();
      },
      unregister: (ids) => {
        for (const id of ids) registered.delete(id);
        return Promise.resolve();
      },
    };
    const sync = createSiteSync(fake, "content.js", () => {});
    registered.add("gfd-gitlab");
    const older = sync(); // reads "revoked"
    await Promise.resolve();
    allowed = true;
    const newer = sync(); // reads "granted"
    // Release every pending read until both syncs finish.
    for (let i = 0; i < 20; i += 1) {
      gates.splice(0).forEach((open) => open());
      await Promise.resolve();
    }
    await Promise.all([older, newer]);
    expect(registered.has("gfd-gitlab")).toBe(true);
  });

  it("keeps working after one sync fails", async () => {
    let calls = 0;
    const errors: number[] = [];
    const fake: SitesApi = {
      contains: () => {
        calls += 1;
        return calls === 1 ? Promise.reject(new Error("boom")) : Promise.resolve(false);
      },
      registeredIds: () => Promise.resolve([]),
      register: () => Promise.resolve(),
      unregister: () => Promise.resolve(),
    };
    const sync = createSiteSync(fake, "content.js", () => errors.push(1));
    await sync();
    await sync();
    expect(errors).toEqual([1]);
    expect(calls).toBe(2);
  });
});

describe("siteAllowed", () => {
  const url = "https://gitlab.com/g/p/-/merge_requests/1";
  it("needs the permission only on an optional site", async () => {
    expect(await siteAllowed(url, () => Promise.resolve(true))).toBe(true);
    expect(await siteAllowed(url, () => Promise.resolve(false))).toBe(false);
    expect(await siteAllowed("https://github.com/o/r/pull/1", () => Promise.resolve(false))).toBe(
      true,
    );
    expect(await siteAllowed("https://evil.example/", () => Promise.resolve(true))).toBe(false);
    expect(await siteAllowed(undefined, () => Promise.resolve(true))).toBe(false);
  });
});
