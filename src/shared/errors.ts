export type DiffErrorCode =
  | "github_access"
  | "github_network"
  | "github_server"
  | "site_not_allowed"
  | "extension_reloaded"
  | "parse";

export interface DiffError {
  code: DiffErrorCode;
  message: string;
}

/** User-visible texts from ENGINEERING.md section 8. */
export function diffError(code: DiffErrorCode, status?: number, site = "GitHub"): DiffError {
  switch (code) {
    case "github_access":
      return {
        code,
        message: `Could not load this pull request's diff. Sign in to ${site} and check you have access, then try again.`,
      };
    case "github_network":
      return { code, message: `Could not reach ${site}. Check your connection and try again.` };
    case "github_server":
      return {
        code,
        message: `${site} returned an error (status ${status ?? "unknown"}). Try again later.`,
      };
    case "site_not_allowed":
      return {
        code,
        message: `The extension is not allowed on ${site}. Allow it in the extension's settings, then reload this page.`,
      };
    case "extension_reloaded":
      return {
        code,
        message: "The extension was reloaded. Refresh this page and try again.",
      };
    case "parse":
      return { code, message: "The diff could not be read. Showing no focused diff." };
  }
}
