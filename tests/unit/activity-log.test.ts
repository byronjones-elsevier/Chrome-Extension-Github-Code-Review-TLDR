import { describe, expect, it } from "vitest";
import { ActivityLog, MAX_LOG_ENTRIES } from "../../src/ui/activity-log";

const at = new Date(2026, 11, 18, 9, 5, 7);

describe("ActivityLog", () => {
  it("keeps lines in order with a local time", () => {
    const log = new ActivityLog();
    log.add("first", at);
    log.add("second", at);
    expect(log.entries()).toEqual([
      { time: "09:05:07", text: "first" },
      { time: "09:05:07", text: "second" },
    ]);
  });

  it("ignores empty text and an immediate repeat, but not a later repeat", () => {
    const log = new ActivityLog();
    expect(log.add("  ", at)).toBe(false);
    expect(log.add("a", at)).toBe(true);
    expect(log.add("a", at)).toBe(false);
    log.add("b", at);
    expect(log.add("a", at)).toBe(true);
    expect(log.size).toBe(3);
  });

  it("keeps details with a line and never treats such a line as a repeat", () => {
    const log = new ActivityLog();
    expect(log.add("failed", at, "call 1")).toBe(true);
    expect(log.add("failed", at, "call 2")).toBe(true);
    expect(log.entries().map((entry) => entry.detail)).toEqual(["call 1", "call 2"]);
  });

  it("drops the oldest lines past the limit", () => {
    const log = new ActivityLog();
    for (let i = 0; i < MAX_LOG_ENTRIES + 3; i += 1) log.add(`line ${i}`, at);
    expect(log.size).toBe(MAX_LOG_ENTRIES);
    expect(log.entries()[0]?.text).toBe("line 3");
  });
});
