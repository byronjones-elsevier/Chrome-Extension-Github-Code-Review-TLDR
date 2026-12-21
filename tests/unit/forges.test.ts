import { describe, expect, it } from "vitest";
import { forgeByHost, forgeById, isSupportedPageUrl } from "../../src/shared/forges";
import { github } from "../../src/shared/forges/github";
import { gitlab } from "../../src/shared/forges/gitlab";
import { portMessageSchema } from "../../src/shared/messages";
import { isValidRouteParts, parsePullRoute } from "../../src/shared/route";

const parts = { forge: "github" as const, owner: "octo", repo: "repo", number: 42 };

describe("forge registry (ENGINEERING.md D-20)", () => {
  it("finds a forge by id and by host, and knows no others yet", () => {
    expect(forgeById("github")).toBe(github);
    expect(forgeByHost("github.com")).toBe(github);
    expect(forgeById("gitlab")).toBe(gitlab);
    expect(forgeByHost("gitlab.com")).toBe(gitlab);
    expect(forgeById("bitbucket")).toBeUndefined();
    expect(forgeByHost("bitbucket.org")).toBeUndefined();
    expect(parsePullRoute("/octo/repo/pull/1", "gitlab.com")).toBeNull();
    expect(parsePullRoute("/octo/repo/-/merge_requests/1", "github.com")).toBeNull();
  });

  it("serves only pages of a supported site, never a lookalike", () => {
    expect(isSupportedPageUrl("https://github.com/octo/repo/pull/1")).toBe(true);
    expect(isSupportedPageUrl("https://github.com.evil.example/x")).toBe(false);
    expect(isSupportedPageUrl("http://github.com/x")).toBe(false);
    expect(isSupportedPageUrl(undefined)).toBe(false);
  });

  it("builds every GitHub address from validated parts", () => {
    expect(github.diffUrl(parts)).toBe("https://github.com/octo/repo/pull/42.diff");
    expect(github.filesUrl(parts)).toBe("https://github.com/octo/repo/pull/42/files");
    expect(github.descriptionPath(parts)).toBe("/octo/repo/pull/42");
  });

  it("keeps the GitHub consent id as owner/repo so saved decisions still apply", () => {
    expect(github.consentId(parts)).toBe("octo/repo");
  });

  it("recognizes GitHub's sign-in paths", () => {
    for (const path of ["/login", "/login/oauth", "/session"]) {
      expect(github.isLoginPath(path)).toBe(true);
    }
    expect(github.isLoginPath("/octo/repo/pull/1")).toBe(false);
  });

  it("validates route parts with the forge", () => {
    expect(isValidRouteParts("github", "octo", "repo", 1)).toBe(true);
    expect(isValidRouteParts("github", "a/b", "repo", 1)).toBe(false);
    expect(isValidRouteParts("gitlab", "group/sub", "repo", 1)).toBe(true);
    expect(isValidRouteParts("gitlab", "group//sub", "repo", 1)).toBe(false);
    expect(isValidRouteParts("bitbucket", "octo", "repo", 1)).toBe(false);
    expect(isValidRouteParts(undefined, "octo", "repo", 1)).toBe(false);
    expect(isValidRouteParts("github", "octo", "repo", 0)).toBe(false);
  });

  it("accepts a consent id of one or more segments in port messages", () => {
    const base = {
      type: "explain" as const,
      requestId: "r1",
      providerId: "p",
      endpoint: "a".repeat(64),
      dialogId: "aaaaaaaa-1111",
      system: "s",
      user: "u",
      schemaName: "report_explanations" as const,
    };
    for (const repo of ["octo/repo", "gitlab.com/group/sub/project"]) {
      expect(portMessageSchema.safeParse({ ...base, repo }).success).toBe(true);
    }
    for (const repo of ["repo", "a//b", "a b/c", "/a/b"]) {
      expect(portMessageSchema.safeParse({ ...base, repo }).success).toBe(false);
    }
  });
});

describe("GitLab forge (ENGINEERING.md D-20)", () => {
  it("recognizes merge request pages, with nested groups", () => {
    expect(gitlab.parseRoute("/ByronScottJones/test-for-pr/-/merge_requests/1")).toEqual({
      forge: "gitlab",
      owner: "ByronScottJones",
      repo: "test-for-pr",
      number: 1,
      view: "conversation",
    });
    expect(gitlab.parseRoute("/group/sub/deep/project/-/merge_requests/12/diffs")).toEqual({
      forge: "gitlab",
      owner: "group/sub/deep",
      repo: "project",
      number: 12,
      view: "files",
    });
  });

  it.each([
    "/group/project",
    "/group/project/-/merge_requests",
    "/group/project/-/merge_requests/0",
    "/group/project/-/merge_requests/1/commits",
    "/group/project/-/merge_requests/1/diffs/extra",
    "/-/merge_requests/1",
    "/group/project/-/issues/1",
    "/octo/repo/pull/1",
  ])("ignores %s", (pathname) => {
    expect(gitlab.parseRoute(pathname)).toBeNull();
  });

  it("builds addresses from validated parts, and keeps ids distinct from GitHub's", () => {
    const parts = { forge: "gitlab" as const, owner: "group/sub", repo: "project", number: 7 };
    expect(gitlab.diffUrl(parts)).toBe(
      "https://gitlab.com/group/sub/project/-/merge_requests/7.diff",
    );
    expect(gitlab.filesUrl(parts)).toBe(
      "https://gitlab.com/group/sub/project/-/merge_requests/7/diffs",
    );
    expect(gitlab.descriptionPath(parts)).toBe("/group/sub/project/-/merge_requests/7");
    expect(gitlab.consentId(parts)).toBe("gitlab.com/group/sub/project");
    expect(gitlab.isLoginPath("/users/sign_in")).toBe(true);
    expect(gitlab.isLoginPath("/group/project/-/merge_requests/7")).toBe(false);
  });

  it("links to a file by the SHA-1 of its path, as GitLab does", async () => {
    // sha1("a") is a known value.
    expect(await gitlab.fileHash("a")).toBe("86f7e437faa5a7fce15d1ddcb9eaeaea377667b8");
    expect(gitlab.lineAnchor("abc", "new", 5)).toBe("abc");
  });

  it("must be allowed from settings, unlike GitHub", () => {
    expect(gitlab.optional).toBe(true);
    expect(github.optional).toBe(false);
    expect(isSupportedPageUrl("https://gitlab.com/g/p/-/merge_requests/1")).toBe(true);
    expect(isSupportedPageUrl("https://gitlab.com.evil.example/x")).toBe(false);
  });
});
