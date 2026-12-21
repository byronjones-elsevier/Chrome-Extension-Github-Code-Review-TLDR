export type LogLevel = "debug" | "info" | "warn" | "error";

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
/** The only events that may be logged. Free text never reaches a log (section 8, REQ-SEC-8). */
export const LOG_CODES = [
  "explain_failed",
  "storage_unrestricted",
  "handler_failed",
  "sites_sync_failed",
] as const;
export type LogCode = (typeof LOG_CODES)[number];

/** Per-field checks: a field passes only in its own known shape, so a key or URL cannot ride along. */
const FIELD_CHECKS: Record<string, (value: unknown) => string | number | undefined> = {
  // Provider ids are random UUIDs made by the options page.
  providerId: (value) =>
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
      ? value
      : undefined,
  // An HTTP status code.
  status: (value) =>
    typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599
      ? value
      : undefined,
  durationMs: (value) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined,
};

export interface LogSink {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** Messages at or above this level are written. Debug logging is off by default. */
let threshold: LogLevel = "warn";

export function setLogLevel(level: LogLevel): void {
  threshold = level;
}

/** Keeps only known fields whose values have that field's exact shape. */
export function safeContext(context: Record<string, unknown>): Record<string, string | number> {
  const safe: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(context)) {
    const check = Object.hasOwn(FIELD_CHECKS, name) ? FIELD_CHECKS[name] : undefined;
    const checked = check?.(value);
    if (checked !== undefined) safe[name] = checked;
  }
  return safe;
}

/** Writes `[focused-diff] <code>` plus validated context. `code` is one of `LOG_CODES`. */
export function log(
  level: LogLevel,
  code: LogCode,
  context: Record<string, unknown> = {},
  sink: LogSink = console,
): void {
  if (ORDER[level] < ORDER[threshold] || !(LOG_CODES as readonly string[]).includes(code)) return;
  sink[level](`[focused-diff] ${code}`, safeContext(context));
}
