import type { Forge, PullRoute, RouteParts } from "./types";

/**
 * A GitLab merge request: `/<group>[/<subgroup>...]/<project>/-/merge_requests/<iid>`,
 * with an optional `/diffs`. The namespace may be nested, so `owner` holds every
 * segment before the project.
 */
const MERGE_REQUEST_PATH =
  /^\/((?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/-\/merge_requests\/([1-9][0-9]*)(\/diffs)?\/?$/;
const NAME = /^[A-Za-z0-9._-]+$/;

function parseRoute(pathname: string): PullRoute | null {
  const match = MERGE_REQUEST_PATH.exec(pathname);
  if (match === null) return null;
  const [, owner, repo, number, diffs] = match;
  if (owner === undefined || repo === undefined || number === undefined) return null;
  return {
    forge: "gitlab",
    owner,
    repo,
    number: Number(number),
    view: diffs === undefined ? "conversation" : "files",
  };
}

const requestBase = (parts: RouteParts): string =>
  `${parts.owner}/${parts.repo}/-/merge_requests/${parts.number}`;

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const gitlab: Forge = {
  id: "gitlab",
  name: "GitLab",
  host: "gitlab.com",
  optional: true,
  originPattern: "https://gitlab.com/*",
  contentMatch: "https://gitlab.com/*/-/merge_requests/*",
  parseRoute,
  isValidProject: (owner, repo) =>
    owner.split("/").every((segment) => NAME.test(segment)) && NAME.test(repo),
  diffUrl: (parts) => `https://gitlab.com/${requestBase(parts)}.diff`,
  filesUrl: (parts) => `https://gitlab.com/${requestBase(parts)}/diffs`,
  // GitLab links to a file by the SHA-1 of its path; a line is not addressable the same way.
  fileHash: sha1Hex,
  lineAnchor: (hash) => hash,
  descriptionPath: (parts) => `/${requestBase(parts)}`,
  isLoginPath: (pathname) =>
    pathname === "/users/sign_in" || pathname.startsWith("/users/sign_in/"),
  consentId: (parts) => `gitlab.com/${parts.owner}/${parts.repo}`,
};
