import { diffError } from "../shared/errors";
import type { DiffRequest, DiffResponse } from "../shared/messages";
import { forgeById } from "../shared/forges";
import { diffUrl } from "../shared/route";

export const MAX_DIFF_BYTES = 5 * 1024 * 1024;

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

interface CappedText {
  text: string;
  truncated: boolean;
}

/** Reads a body but stops after `maxBytes` so a huge diff cannot exhaust memory. */
async function readCapped(response: Response, maxBytes: number): Promise<CappedText> {
  if (response.body === null) {
    const whole = await response.text();
    return { text: whole, truncated: false };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = maxBytes - received;
    if (value.byteLength > room) {
      text += decoder.decode(value.subarray(0, room));
      await reader.cancel();
      return { text, truncated: true };
    }
    text += decoder.decode(value, { stream: true });
    received += value.byteLength;
  }
  return { text: text + decoder.decode(), truncated: false };
}

function isLoginRedirect(response: Response, forgeId: DiffRequest["forge"]): boolean {
  if (!response.redirected) return false;
  try {
    const { pathname } = new URL(response.url);
    return forgeById(forgeId)?.isLoginPath(pathname) ?? false;
  } catch {
    return false;
  }
}

/**
 * Fetches the pull request's .diff (REQ-PAGE-4). The URL is rebuilt from the
 * validated route, GitHub redirects to patch-diff.githubusercontent.com, and
 * reading stops at the size limit.
 */
export async function fetchDiff(
  request: Pick<DiffRequest, "forge" | "owner" | "repo" | "number">,
  fetchImpl: FetchLike = fetch,
  maxBytes: number = MAX_DIFF_BYTES,
): Promise<DiffResponse> {
  const site = forgeById(request.forge)?.name ?? "GitHub";
  let response: Response;
  try {
    response = await fetchImpl(diffUrl(request), {
      credentials: "include",
      redirect: "follow",
      headers: { Accept: "text/plain" },
    });
  } catch {
    return { ok: false, error: diffError("github_network", undefined, site) };
  }
  if ([401, 403, 404].includes(response.status) || isLoginRedirect(response, request.forge)) {
    return { ok: false, error: diffError("github_access", undefined, site) };
  }
  if (!response.ok) {
    return { ok: false, error: diffError("github_server", response.status, site) };
  }
  if ((response.headers.get("content-type") ?? "").includes("text/html")) {
    // A 200 HTML page instead of a diff is the site's sign-in page.
    return { ok: false, error: diffError("github_access", undefined, site) };
  }
  try {
    const { text, truncated } = await readCapped(response, maxBytes);
    return { ok: true, text, truncated };
  } catch {
    return { ok: false, error: diffError("github_network", undefined, site) };
  }
}
