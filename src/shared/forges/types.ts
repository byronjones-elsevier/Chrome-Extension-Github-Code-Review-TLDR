export type ForgeId = "github" | "gitlab";

export interface PullRoute {
  forge: ForgeId;
  /** The account, organization, or namespace that owns the project. */
  owner: string;
  repo: string;
  number: number;
  view: "conversation" | "files";
}

/** The parts of a route that name a pull request, as sent between the page and the worker. */
export type RouteParts = Pick<PullRoute, "forge" | "owner" | "repo" | "number">;

/**
 * Everything that differs between sites that host pull requests (ENGINEERING.md
 * D-20). The diff parser, filters, prompts, providers, cache, and dialog never
 * mention a site; they use a route and these functions.
 */
export interface Forge {
  id: ForgeId;
  /** The site's name in messages shown to the user. */
  name: string;
  /** The site's host name, as in `location.hostname`. */
  host: string;
  /**
   * Whether the extension must be allowed on the site from settings. The site is
   * then not in the install-time permissions, so installing or updating never
   * disables the extension (ENGINEERING.md D-20).
   */
  optional: boolean;
  /** The host permission pattern for the site, such as `https://gitlab.com/*`. */
  originPattern: string;
  /** Match pattern for the pages the content script runs on. */
  contentMatch: string;
  /** Recognizes a pull request page from its path, or returns null. */
  parseRoute(pathname: string): PullRoute | null;
  /** True when the owner and project parts could have come from `parseRoute`. */
  isValidProject(owner: string, repo: string): boolean;
  /** The only address the worker fetches for the diff (REQ-PAGE-4), built from validated parts. */
  diffUrl(parts: RouteParts): string;
  /** The address of the files view, for links to a line. */
  filesUrl(parts: RouteParts): string;
  /** A hash of a file path that the site uses in its links to that file. */
  fileHash(path: string): Promise<string>;
  /** The link fragment to a line of a file, given `fileHash`. */
  lineAnchor(hash: string, side: "old" | "new", line: number): string;
  /** The same-origin path of the page that shows the description. */
  descriptionPath(parts: RouteParts): string;
  /** True when a redirect landed on the site's sign-in page. */
  isLoginPath(pathname: string): boolean;
  /** The id that consent decisions and the activity are keyed by. */
  consentId(parts: RouteParts): string;
}
