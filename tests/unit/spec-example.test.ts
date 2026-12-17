import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyze } from "../../src/core/analyze";
import { parseDiff } from "../../src/core/diff-parse";
import { summaryLine } from "../../src/core/summary";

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

describe("worked example result (section 5.8)", () => {
  it("hides block A and shows block B as lines 3 to 10", async () => {
    const spec = readFileSync("ENGINEERING.md", "utf8");
    const section = spec.slice(spec.indexOf("### 5.8 Worked example"));
    const example = /```diff\n([\s\S]*?)\n```/.exec(section)?.[1] ?? "";
    const result = await analyze(parseDiff(`${example}\n`), 3);
    expect(summaryLine(result)).toBe(
      "Showing 1 of 2 changed blocks in 1 file. Hidden: 1 import reorder.",
    );
    expect(result.sections).toHaveLength(1);
    expect(result.sections[0]?.range).toEqual({ side: "new", start: 3, end: 10 });
    expect(result.sections[0]?.rows[0]).toMatchObject({
      kind: "hidden",
      category: "import-reorder",
    });
  });
});
