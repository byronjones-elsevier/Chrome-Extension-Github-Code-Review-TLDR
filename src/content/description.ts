import { forgeById } from "../shared/forges";
import { MAX_DESCRIPTION_CHARS } from "../shared/constants";
import type { PullRoute } from "../shared/route";

/** Where GitHub puts the pull request's first comment (its description) in the classic and new experiences. */
const BODY_SELECTORS = [
  ".js-discussion .js-comment-body",
  ".timeline-comment .comment-body",
  '[data-testid="issue-body"] .markdown-body',
  '[data-testid="markdown-body"]',
] as const;

/** Where the pull request title is: the classic header, then the new experience's page header. */
const TITLE_SELECTORS = [
  ".js-issue-title",
  '[data-component="PH_Title"]',
  "bdi.markdown-title",
] as const;

/** The title from a page document: the header element, else the tab title ("Title by user · Pull Request #1 · owner/repo"). */
export function titleFrom(doc: Document): string | undefined {
  for (const selector of TITLE_SELECTORS) {
    const text = doc.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();
    if (text !== undefined && text !== "") return text;
  }
  const tab = /^(.+?)(?: by [\w.[\]-]+)? · Pull Request #\d+\b/.exec(doc.title ?? "");
  const text = tab?.[1]?.trim();
  return text === undefined || text === "" ? undefined : text;
}

/** Rendered text of the description in a page document, or undefined when it cannot be found. */
export function descriptionFrom(doc: Document): string | undefined {
  for (const selector of BODY_SELECTORS) {
    const element = doc.querySelector(selector);
    // A rendered Markdown body only; textContent never carries markup or HTML comments forward.
    const text = element?.textContent
      ?.replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (text !== undefined && text !== "") return text.slice(0, MAX_DESCRIPTION_CHARS + 1);
  }
  return undefined;
}

/**
 * The pull request description, read from the current page when it is the
 * Conversation view, otherwise from that page fetched with the user's own
 * session. Any failure yields undefined, so nothing is sent rather than a guess.
 */
export async function readDescription(
  route: PullRoute,
  fetchImpl: typeof fetch = fetch,
): Promise<string | undefined> {
  const here = descriptionFrom(document);
  if (here !== undefined) return here;
  try {
    const path = forgeById(route.forge)?.descriptionPath(route);
    if (path === undefined) return undefined;
    const response = await fetchImpl(path, {
      credentials: "same-origin",
      headers: { Accept: "text/html" },
    });
    if (!response.ok) return undefined;
    const page = new DOMParser().parseFromString(await response.text(), "text/html");
    return descriptionFrom(page);
  } catch {
    return undefined;
  }
}
