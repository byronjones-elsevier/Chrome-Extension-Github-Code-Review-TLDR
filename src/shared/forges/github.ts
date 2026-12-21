import { sha256Hex } from "../../core/hash";
import type { Forge, PullRoute, RouteParts } from "./types";

const PULL_PATH =
  /^\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/pull\/([1-9][0-9]*)(\/files|\/changes)?\/?$/;
const NAME = /^[A-Za-z0-9._-]+$/;

/**
 * Recognizes the two pull request views the extension supports (REQ-PAGE-1).
 * GitHub's newer Files changed view uses `/changes` as well as `/files`.
 * Commit-range and per-commit views are non-goals, so they return null.
 */
function parseRoute(pathname: string): PullRoute | null {
  const match = PULL_PATH.exec(pathname);
  if (match === null) return null;
  const [, owner, repo, number, files] = match;
  if (owner === undefined || repo === undefined || number === undefined) return null;
  return {
    forge: "github",
    owner,
    repo,
    number: Number(number),
    view: files === undefined ? "conversation" : "files",
  };
}

const pullBase = (parts: RouteParts): string => `${parts.owner}/${parts.repo}/pull/${parts.number}`;

export const github: Forge = {
  id: "github",
  name: "GitHub",
  host: "github.com",
  optional: false,
  originPattern: "https://github.com/*",
  contentMatch: "https://github.com/*/*/pull/*",
  parseRoute,
  isValidProject: (owner, repo) => NAME.test(owner) && NAME.test(repo),
  diffUrl: (parts) => `https://github.com/${pullBase(parts)}.diff`,
  filesUrl: (parts) => `https://github.com/${pullBase(parts)}/files`,
  fileHash: (path) => sha256Hex(path),
  lineAnchor: (hash, side, line) => `diff-${hash}${side === "new" ? "R" : "L"}${line}`,
  descriptionPath: (parts) => `/${pullBase(parts)}`,
  isLoginPath: (pathname) =>
    pathname === "/login" || pathname.startsWith("/login/") || pathname === "/session",
  // Kept as `owner/repo` so decisions saved before other sites existed still apply.
  consentId: (parts) => `${parts.owner}/${parts.repo}`,
};
