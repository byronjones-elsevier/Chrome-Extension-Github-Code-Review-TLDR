export type DiffErrorCode =
  "github_access" | "github_network" | "github_server" | "extension_reloaded" | "parse";

export interface DiffError {
  code: DiffErrorCode;
  message: string;
}

/** User-visible texts from ENGINEERING.md section 8. */
export function diffError(code: DiffErrorCode, status?: number): DiffError {
  switch (code) {
    case "github_access":
      return {
        code,
        message:
          "Could not load this pull request's diff. Sign in to GitHub and check you have access, then try again.",
      };
    case "github_network":
      return { code, message: "Could not reach GitHub. Check your connection and try again." };
    case "github_server":
      return {
        code,
        message: `GitHub returned an error (status ${status ?? "unknown"}). Try again later.`,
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
