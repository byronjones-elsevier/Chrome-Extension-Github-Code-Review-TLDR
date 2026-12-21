import { isSupportedPageUrl } from "../shared/forges";
import { isDiffRequest, type DiffResponse } from "../shared/messages";
import { fetchDiff } from "./diff-fetch";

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
): Promise<DiffResponse> | null {
  if (!isDiffRequest(message)) return null;
  if (sender.id !== extensionId || !isSupportedPageUrl(sender.url)) {
    return null;
  }
  return fetcher(message);
}
