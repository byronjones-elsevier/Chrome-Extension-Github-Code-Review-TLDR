export type LlmErrorCode =
  | "no_provider"
  | "no_permission"
  | "site_not_allowed"
  | "no_consent"
  | "endpoint_changed"
  | "auth"
  | "rate_limit"
  | "quota"
  | "timeout"
  | "network"
  | "bad_request"
  | "bad_output"
  | "server"
  | "cancelled";

export interface LlmError {
  code: LlmErrorCode;
  message: string;
}

export interface ErrorContext {
  providerName: string;
  host: string;
  status?: number;
}

/** User-visible texts from ENGINEERING.md section 8. Never includes keys, URLs, or content. */
export function llmError(code: LlmErrorCode, context: ErrorContext): LlmError {
  const { providerName: name, host } = context;
  switch (code) {
    case "no_provider":
      return { code, message: "No AI provider is configured. Open settings to add one." };
    case "no_permission":
      return {
        code,
        message: `Permission needed for ${host}. Open settings and re-save the provider.`,
      };
    case "site_not_allowed":
      return {
        code,
        message:
          "The extension is no longer allowed on this site. Reload the page, or allow it in the extension's settings.",
      };
    case "no_consent":
      return { code, message: "AI explanations are disabled for this repository." };
    case "endpoint_changed":
      return {
        code,
        message: `The address of ${name} changed after you approved sending. Close and reopen this dialog to review it.`,
      };
    case "auth":
      // A local server that refuses a browser extension is usually an origin allow-list, not a key.
      return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)
        ? {
            code,
            message: `${name} (${host}) refused the request (status ${context.status ?? "unknown"}). If a key is required, check it. For Ollama, restart it with OLLAMA_ORIGINS=chrome-extension://* so it accepts this extension.`,
          }
        : { code, message: `${name} rejected the API key.` };
    case "rate_limit":
      return { code, message: `${name} is rate limiting requests. Try again later.` };
    case "quota":
      return {
        code,
        message: `${name} says the account is out of credit or over its spending limit. Check the plan and billing at the provider, then try again.`,
      };
    case "timeout":
      return { code, message: `${name} did not respond in time.` };
    case "network":
      return {
        code,
        message: `Could not reach ${host}. Check the URL, your network or proxy, and the certificate.`,
      };
    case "bad_request":
      return {
        code,
        message: `${name} rejected the request (status ${context.status ?? "unknown"}). Check the model name and base URL.`,
      };
    case "bad_output":
      return { code, message: "Explanation unavailable." };
    case "server":
      return { code, message: `${name} returned a server error.` };
    case "cancelled":
      return { code, message: "Cancelled." };
  }
}

/** Maps an HTTP status from a provider to an error code. */
export function codeForStatus(status: number): LlmErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  return "bad_request";
}
