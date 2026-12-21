import { describe, expect, it } from "vitest";
import { forgeByHost, forgeById, isSupportedPageUrl } from "../../src/shared/forges";
import { github } from "../../src/shared/forges/github";
import { portMessageSchema } from "../../src/shared/messages";
import { isValidRouteParts, parsePullRoute } from "../../src/shared/route";

const parts = { forge: "github" as const, owner: "octo", repo: "repo", number: 42 };

describe("forge registry (ENGINEERING.md D-20)", () => {
  it("finds a forge by id and by host, and knows no others yet", () => {
    expect(forgeById("github")).toBe(github);
    expect(forgeByHost("github.com")).toBe(github);
    expect(forgeById("gitlab")).toBeUndefined();
    expect(forgeByHost("gitlab.com")).toBeUndefined();
    expect(parsePullRoute("/octo/repo/pull/1", "gitlab.com")).toBeNull();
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
    expect(isValidRouteParts("gitlab", "octo", "repo", 1)).toBe(false);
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
