export type LogLevel = "debug" | "info" | "warn" | "error";

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
/** Context keys that may be logged; anything else is dropped (section 8, REQ-SEC-8). */
const ALLOWED_KEYS = new Set(["providerId", "status", "durationMs"]);
const SAFE_TEXT = /^[A-Za-z0-9_.-]{1,64}$/;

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

/** Keeps only allow-listed keys with short, plain values, so no key, URL, code, or prompt can pass. */
export function safeContext(context: Record<string, unknown>): Record<string, string | number> {
  const safe: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(context)) {
    if (!ALLOWED_KEYS.has(name)) continue;
    if (typeof value === "number" && Number.isFinite(value)) safe[name] = value;
    else if (typeof value === "string" && SAFE_TEXT.test(value)) safe[name] = value;
  }
  return safe;
}

/** Writes `[focused-diff] <code>` plus allow-listed context. `code` must be a short identifier. */
export function log(
  level: LogLevel,
  code: string,
  context: Record<string, unknown> = {},
  sink: LogSink = console,
): void {
  if (ORDER[level] < ORDER[threshold] || !SAFE_TEXT.test(code)) return;
  sink[level](`[focused-diff] ${code}`, safeContext(context));
}
