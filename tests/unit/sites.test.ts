import { describe, expect, it, vi } from "vitest";
import { scriptId, syncSites, type SitesApi } from "../../src/background/sites";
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
