import { forgeOfPageUrl, isSupportedPageUrl } from "../shared/forges";
import { diffError } from "../shared/errors";
import { isDiffRequest, type DiffResponse } from "../shared/messages";
import { fetchDiff } from "./diff-fetch";
import { siteAllowed } from "./sites";

interface SenderLike {
  id?: string | undefined;
  url?: string | undefined;
}

type DiffFetcher = typeof fetchDiff;

/**
 * Answers a `diff` message, or returns null when the message is not ours to
 * handle. Only this extension's own content scripts on github.com are served.
 */
export function handleMessage(
  message: unknown,
  sender: SenderLike,
  extensionId: string,
  fetcher: DiffFetcher = fetchDiff,
  hasPermission: (pattern: string) => Promise<boolean> = () => Promise.resolve(false),
): Promise<DiffResponse> | null {
  if (!isDiffRequest(message)) return null;
  if (sender.id !== extensionId || !isSupportedPageUrl(sender.url)) {
    return null;
  }
  // An optional site is served only while its permission is held, so a page that was open
  // when the user revoked it gets nothing (ENGINEERING.md D-20).
  return siteAllowed(sender.url, hasPermission).then((allowed) =>
    allowed
      ? fetcher(message)
      : {
          ok: false as const,
          error: diffError("site_not_allowed", undefined, forgeOfPageUrl(sender.url)?.name),
        },
  );
}
