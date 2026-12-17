import { describe, expect, it } from "vitest";
import { analyze } from "../../src/core/analyze";
import { DEFAULT_FILTERS } from "../../src/core/filters";
import { parseDiff } from "../../src/core/diff-parse";

function fileDiff(path: string, hunks: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    "index 1111111..2222222 100644",
    `--- a/${path}`,
    `+++ b/${path}`,
    ...hunks,
    "",
  ].join("\n");
}

const FUNCTION = ["function area(w, h) {", "  const a = w * h;", "  return a;", "}"];

function parse(text: string) {
  return parseDiff(text, { truncated: false, maxFiles: 300 });
}

describe("move detection (REQ-FILT-5)", () => {
  it("hides an identical deletion and addition across files and lists the move", async () => {
    const text =
      fileDiff("a.ts", ["@@ -1,6 +1,2 @@", " keep", ...FUNCTION.map((l) => "-" + l), " end"]) +
      fileDiff("b.ts", ["@@ -1,2 +1,6 @@", " keep", ...FUNCTION.map((l) => "+" + l), " end"]);
    const result = await analyze(parse(text), 3);
    expect(result.moves).toEqual([
      {
        from: { path: "a.ts", start: 2, end: 5 },
        to: { path: "b.ts", start: 2, end: 5 },
        lines: 4,
      },
    ]);
    expect(result.shown).toBe(0);
    expect(result.hidden.moved).toBe(2);
  });

  it("does not match a near miss that differs by one token", async () => {
    const changed = FUNCTION.map((l) => l.replace("w * h", "w + h"));
    const text =
      fileDiff("a.ts", ["@@ -1,6 +1,2 @@", " keep", ...FUNCTION.map((l) => "-" + l), " end"]) +
      fileDiff("b.ts", ["@@ -1,2 +1,6 @@", " keep", ...changed.map((l) => "+" + l), " end"]);
    const result = await analyze(parse(text), 3);
    expect(result.moves).toEqual([]);
    expect(result.shown).toBe(2);
  });

  it("ignores blocks shorter than three non-blank lines", async () => {
    const short = FUNCTION.slice(0, 2);
    const text =
      fileDiff("a.ts", ["@@ -1,4 +1,2 @@", " keep", ...short.map((l) => "-" + l), " end"]) +
      fileDiff("b.ts", ["@@ -1,2 +1,4 @@", " keep", ...short.map((l) => "+" + l), " end"]);
    expect((await analyze(parse(text), 3)).moves).toEqual([]);
  });

  it("matches one to one", async () => {
    const text =
      fileDiff("a.ts", ["@@ -1,6 +1,2 @@", " keep", ...FUNCTION.map((l) => "-" + l), " end"]) +
      fileDiff("b.ts", ["@@ -1,6 +1,2 @@", " keep", ...FUNCTION.map((l) => "-" + l), " end"]) +
      fileDiff("c.ts", ["@@ -1,2 +1,6 @@", " keep", ...FUNCTION.map((l) => "+" + l), " end"]);
    const result = await analyze(parse(text), 3);
    expect(result.moves).toHaveLength(1);
    expect(result.shown).toBe(1);
  });

  it("is skipped when the move filter is off", async () => {
    const text =
      fileDiff("a.ts", ["@@ -1,6 +1,2 @@", " keep", ...FUNCTION.map((l) => "-" + l), " end"]) +
      fileDiff("b.ts", ["@@ -1,2 +1,6 @@", " keep", ...FUNCTION.map((l) => "+" + l), " end"]);
    const result = await analyze(parse(text), 3, { ...DEFAULT_FILTERS, moves: false });
    expect(result.moves).toEqual([]);
    expect(result.shown).toBe(2);
  });
});
