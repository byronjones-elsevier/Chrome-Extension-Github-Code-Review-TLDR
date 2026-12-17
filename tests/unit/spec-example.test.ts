import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDiff } from "../../src/core/diff-parse";

// Spec-drift test (ENGINEERING.md 11.3): the worked example in section 5.8 is
// the first file of tests/fixtures/mixed.diff, and its hunk counts are honest.
describe("worked example (section 5.8)", () => {
  const spec = readFileSync("ENGINEERING.md", "utf8");
  const section = spec.slice(spec.indexOf("### 5.8 Worked example"));
  const example = /```diff\n([\s\S]*?)\n```/.exec(section)?.[1] ?? "";

  it("is the first file of the shared fixture", () => {
    expect(example).not.toBe("");
    expect(readFileSync("tests/fixtures/mixed.diff", "utf8").startsWith(`${example}\n`)).toBe(true);
  });

  it("parses with every line accounted for by the hunk header", () => {
    const hunk = parseDiff(`${example}\n`).files[0]?.hunks[0];
    const old = hunk?.lines.filter((line) => line.kind !== "add").length;
    const added = hunk?.lines.filter((line) => line.kind !== "del").length;
    expect([old, added]).toEqual([7, 10]);
  });
});
