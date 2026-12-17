export interface PullRoute {
  owner: string;
  repo: string;
  number: number;
  view: "conversation" | "files";
}

const PULL_PATH = /^\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/pull\/([1-9][0-9]*)(\/files)?\/?$/;

/**
 * Recognizes the two pull request views the extension supports (REQ-PAGE-1).
 * Commit-range and per-commit views are non-goals, so they return null.
 */
export function parsePullRoute(pathname: string): PullRoute | null {
  const match = PULL_PATH.exec(pathname);
  if (match === null) {
    return null;
  }
  const [, owner, repo, number, files] = match;
  if (owner === undefined || repo === undefined || number === undefined) {
    return null;
  }
  return {
    owner,
    repo,
    number: Number(number),
    view: files === undefined ? "conversation" : "files",
  };
}

/** Builds the only GitHub URL the extension fetches (REQ-PAGE-4). */
export function diffUrl(route: PullRoute): string {
  return `https://github.com/${route.owner}/${route.repo}/pull/${route.number}.diff`;
}
