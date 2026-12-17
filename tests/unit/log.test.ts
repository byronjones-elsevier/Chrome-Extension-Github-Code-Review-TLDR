import { describe, expect, it, vi } from "vitest";
import { log, safeContext, setLogLevel, type LogSink } from "../../src/shared/log";

const ID = "123e4567-e89b-42d3-a456-426614174000";

function sink(): LogSink & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const write = (...args: unknown[]): void => void calls.push(args);
  return { calls, debug: write, info: write, warn: write, error: write };
}

describe("log (section 8, REQ-SEC-8)", () => {
  it("keeps only allow-listed context with plain values", () => {
    expect(
      safeContext({
        providerId: ID,
        status: 429,
        durationMs: 12,
        key: "sk-secret",
        url: "https://u:p@host/",
        prompt: "const x = 1",
      }),
    ).toEqual({ providerId: ID, status: 429, durationMs: 12 });
  });

  it("drops values that do not have their field's shape", () => {
    expect(safeContext({ providerId: "sk-abc def", status: Number.NaN })).toEqual({});
    expect(safeContext({ providerId: "https://evil/?k=1" })).toEqual({});
  });

  it("does not let a secret-shaped string pass as a provider id or a status", () => {
    expect(safeContext({ providerId: "sk-12345678901234567890" })).toEqual({});
    expect(safeContext({ status: "sk-12345678901234567890", durationMs: "12" })).toEqual({});
    expect(safeContext({ status: 42.5 })).toEqual({});
    expect(safeContext({ status: 99 })).toEqual({});
    expect(safeContext({ durationMs: -1 })).toEqual({});
  });

  it("writes warnings and errors but not debug or info by default", () => {
    setLogLevel("warn");
    const s = sink();
    log("debug", "explain_failed", {}, s);
    log("info", "explain_failed", {}, s);
    log("warn", "handler_failed", { providerId: ID, key: "secret" }, s);
    expect(s.calls).toEqual([["[focused-diff] handler_failed", { providerId: ID }]]);
  });

  it("refuses an event that is not in the fixed list", () => {
    const s = sink();
    log("error", "sk-12345678901234567890" as unknown as "handler_failed", {}, s);
    expect(s.calls).toEqual([]);
    vi.restoreAllMocks();
  });
});
