import { forgeByHost, forgeById } from "./forges";
import type { PullRoute, RouteParts } from "./forges";

export type { ForgeId, PullRoute, RouteParts } from "./forges";

/**
 * Recognizes a pull request page of a supported site from its host and path
 * (REQ-PAGE-1). The host defaults to GitHub's.
 */
export function parsePullRoute(pathname: string, host = "github.com"): PullRoute | null {
  return forgeByHost(host)?.parseRoute(pathname) ?? null;
}

/** Builds the only address the extension fetches for a diff (REQ-PAGE-4). */
export function diffUrl(route: RouteParts): string {
  const forge = forgeById(route.forge);
  if (forge === undefined) throw new Error("unknown forge");
  return forge.diffUrl(route);
}

/** True when the parts could have come from `parsePullRoute`. */
export function isValidRouteParts(
  forge: unknown,
  owner: unknown,
  repo: unknown,
  number: unknown,
): boolean {
  const known = forgeById(forge);
  return (
    known !== undefined &&
    typeof owner === "string" &&
    typeof repo === "string" &&
    known.isValidProject(owner, repo) &&
    typeof number === "number" &&
    Number.isSafeInteger(number) &&
    number > 0
  );
}
