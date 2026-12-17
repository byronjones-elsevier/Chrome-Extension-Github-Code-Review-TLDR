import { describe, expect, it, vi } from "vitest";
import { log, safeContext, setLogLevel, type LogSink } from "../../src/shared/log";

function sink(): LogSink & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const write = (...args: unknown[]): void => void calls.push(args);
  return { calls, debug: write, info: write, warn: write, error: write };
}

describe("log (section 8, REQ-SEC-8)", () => {
  it("keeps only allow-listed context with plain values", () => {
    expect(
      safeContext({
        providerId: "p1",
        status: 429,
        durationMs: 12,
        key: "sk-secret",
        url: "https://u:p@host/",
        prompt: "const x = 1",
      }),
    ).toEqual({ providerId: "p1", status: 429, durationMs: 12 });
  });

  it("drops values that are not short identifiers", () => {
    expect(safeContext({ providerId: "sk-abc def", status: Number.NaN })).toEqual({});
    expect(safeContext({ providerId: "https://evil/?k=1" })).toEqual({});
  });

  it("writes warnings and errors but not debug or info by default", () => {
    setLogLevel("warn");
    const s = sink();
    log("debug", "a", {}, s);
    log("info", "b", {}, s);
    log("warn", "c", { providerId: "p1", key: "secret" }, s);
    expect(s.calls).toEqual([["[focused-diff] c", { providerId: "p1" }]]);
  });

  it("refuses a code that is not an identifier", () => {
    const s = sink();
    log("error", "leaks: sk-abc", {}, s);
    expect(s.calls).toEqual([]);
    vi.restoreAllMocks();
  });
});
