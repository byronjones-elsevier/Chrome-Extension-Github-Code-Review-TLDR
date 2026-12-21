import { describe, expect, it, vi } from "vitest";
import { fetchDiff, MAX_DIFF_BYTES } from "../../src/background/diff-fetch";
import { handleMessage } from "../../src/background/handle-message";

const route = { forge: "github" as const, owner: "octo", repo: "repo", number: 7 };

function responseWith(
  body: string,
  init: ResponseInit = {},
  extra: Partial<Response> = {},
): Response {
  const response = new Response(body, { headers: { "content-type": "text/plain" }, ...init });
  for (const [key, value] of Object.entries(extra)) {
    Object.defineProperty(response, key, { value });
  }
  return response;
}

describe("fetchDiff", () => {
  it("fetches the rebuilt .diff URL with credentials and returns the text", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(responseWith("diff --git a/x b/x\n"));
    const result = await fetchDiff(route, fetchImpl);
    expect(result).toEqual({ ok: true, text: "diff --git a/x b/x\n", truncated: false });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://github.com/octo/repo/pull/7.diff",
      expect.objectContaining({ credentials: "include", redirect: "follow" }),
    );
  });

  it.each([401, 403, 404])("maps %i to the access error", async (status) => {
    const result = await fetchDiff(route, async () => responseWith("no", { status }));
    expect(result).toMatchObject({ ok: false, error: { code: "github_access" } });
  });

  it("maps a login redirect and a 200 HTML page to the access error", async () => {
    const redirected = responseWith(
      "",
      {},
      { redirected: true, url: "https://github.com/login?x=1" },
    );
    expect(await fetchDiff(route, async () => redirected)).toMatchObject({
      error: { code: "github_access" },
    });
    const html = new Response("<html>", {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    expect(await fetchDiff(route, async () => html)).toMatchObject({
      error: { code: "github_access" },
    });
  });

  it("maps 5xx and 429 to the server error with the status", async () => {
    const result = await fetchDiff(route, async () => responseWith("", { status: 503 }));
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "github_server",
        message: "GitHub returned an error (status 503). Try again later.",
      },
    });
    expect(await fetchDiff(route, async () => responseWith("", { status: 429 }))).toMatchObject({
      error: { code: "github_server" },
    });
  });

  it("maps a thrown fetch to the network error", async () => {
    const result = await fetchDiff(route, async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(result).toMatchObject({ ok: false, error: { code: "github_network" } });
  });

  it("stops reading at the size limit and reports truncation", async () => {
    const big = "x".repeat(100);
    const result = await fetchDiff(route, async () => responseWith(big), 40);
    expect(result).toEqual({ ok: true, text: "x".repeat(40), truncated: true });
    expect(MAX_DIFF_BYTES).toBe(5 * 1024 * 1024);
  });

  it("decodes multi-byte characters split across chunks", async () => {
    const result = await fetchDiff(route, async () => responseWith("日本語"));
    expect(result).toMatchObject({ ok: true, text: "日本語" });
  });
});

describe("handleMessage", () => {
  const good = { type: "diff", ...route };
  const sender = { id: "ext", url: "https://github.com/octo/repo/pull/7/files" };
  const fetcher = vi.fn().mockResolvedValue({ ok: true, text: "", truncated: false });

  it("serves valid requests from this extension on github.com", async () => {
    expect(await handleMessage(good, sender, "ext", fetcher)).toEqual({
      ok: true,
      text: "",
      truncated: false,
    });
    expect(fetcher).toHaveBeenCalledWith(good);
  });

  it.each([
    ["wrong sender id", good, { id: "other", url: sender.url }],
    ["non-github page", good, { id: "ext", url: "https://evil.example/pull/7" }],
    ["lookalike host", good, { id: "ext", url: "https://github.com.evil.example/x" }],
    ["bad owner", { ...good, owner: "a/b" }, sender],
    ["bad number", { ...good, number: -1 }, sender],
    ["unknown forge", { ...good, forge: "bitbucket" }, sender],
    ["missing forge", { type: "diff", owner: "octo", repo: "repo", number: 7 }, sender],
    ["wrong type", { ...good, type: "llm" }, sender],
    ["not an object", "diff", sender],
  ])("ignores %s", (_name, message, from) => {
    fetcher.mockClear();
    expect(handleMessage(message, from, "ext", fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("handleMessage on an optional site (D-20)", () => {
  const request = { type: "diff", forge: "gitlab", owner: "g", repo: "p", number: 1 };
  const sender = { id: "ext", url: "https://gitlab.com/g/p/-/merge_requests/1" };
  const fetcher = vi.fn().mockResolvedValue({ ok: true, text: "d", truncated: false });

  it("serves the page only while the permission is held", async () => {
    fetcher.mockClear();
    const served = await handleMessage(request, sender, "ext", fetcher, () =>
      Promise.resolve(true),
    );
    expect(served).toMatchObject({ ok: true });
    const refused = await handleMessage(request, sender, "ext", fetcher, () =>
      Promise.resolve(false),
    );
    expect(refused).toMatchObject({ ok: false, error: { code: "site_not_allowed" } });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
