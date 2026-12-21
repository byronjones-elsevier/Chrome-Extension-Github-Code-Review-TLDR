import { describe, expect, it } from "vitest";
import { diffUrl, parsePullRoute } from "../../src/shared/route";

describe("parsePullRoute", () => {
  it("recognizes the conversation view", () => {
    expect(parsePullRoute("/octo/repo.name/pull/42")).toEqual({
      forge: "github",
      owner: "octo",
      repo: "repo.name",
      number: 42,
      view: "conversation",
    });
  });

  it("recognizes the files view with or without a trailing slash", () => {
    expect(parsePullRoute("/octo/repo/pull/7/files")?.view).toBe("files");
    expect(parsePullRoute("/octo/repo/pull/7/files/")?.view).toBe("files");
  });

  it("recognizes /changes, GitHub's newer name for the files view", () => {
    expect(parsePullRoute("/octo/repo/pull/7/changes")?.view).toBe("files");
    expect(parsePullRoute("/octo/repo/pull/7/changes/")?.view).toBe("files");
  });

  it.each([
    "/octo/repo",
    "/octo/repo/pulls",
    "/octo/repo/pull/0",
    "/octo/repo/pull/007",
    "/octo/repo/pull/abc",
    "/octo/repo/pull/7/commits",
    "/octo/repo/pull/7/commits/abcdef0",
    "/octo/repo/pull/7/files/abcdef0..1234567",
    "/octo/repo/pull/7/changes/abcdef0..1234567",
    "/octo/repo/issues/7",
    "",
  ])("rejects %j", (pathname) => {
    expect(parsePullRoute(pathname)).toBeNull();
  });
});

describe("diffUrl", () => {
  it("builds the same-origin .diff URL from a validated route", () => {
    const route = parsePullRoute("/octo/repo/pull/42/files");
    expect(route).not.toBeNull();
    if (route !== null) {
      expect(diffUrl(route)).toBe("https://github.com/octo/repo/pull/42.diff");
    }
  });
});
