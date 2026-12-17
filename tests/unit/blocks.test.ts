import { describe, expect, it } from "vitest";
import { analyze } from "../../src/core/analyze";
import { buildSections, findBlocks } from "../../src/core/blocks";
import { parseDiff, type FileDiff } from "../../src/core/diff-parse";
import { summaryLine, EMPTY_HIDDEN } from "../../src/core/summary";
import { readFileSync } from "node:fs";

function fileWith(lines: string[]): FileDiff {
  const body = lines.join("\n");
  const text = `diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,${lines.length} +1,${lines.length} @@\n${body}\n`;
  const file = parseDiff(text).files[0];
  if (file === undefined) throw new Error("fixture did not parse");
  return file;
}

describe("findBlocks", () => {
  it("returns maximal runs of changed lines with removed and added text", () => {
    const file = fileWith([" a", "-b", "+c", "+d", " e", "-f", " g"]);
    const blocks = findBlocks(file, 0);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ start: 1, end: 4, removed: ["b"], added: ["c", "d"] });
    expect(blocks[1]).toMatchObject({ start: 5, end: 6, removed: ["f"], added: [] });
  });
});

describe("buildSections", () => {
  const lines = [" a", " b", " c", "+x", " d", " e", " f", " g", "+y", " h", " i", " j"];

  it("merges blocks whose gap is at most twice the context", () => {
    const file = fileWith(lines);
    const sections = buildSections(file, 0, findBlocks(file, 0), 3);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.blocks).toHaveLength(2);
    expect(sections[0]?.range).toEqual({ side: "new", start: 1, end: 12 });
  });

  it("keeps blocks apart when the gap is larger and limits context to the hunk", () => {
    const file = fileWith(lines);
    const sections = buildSections(file, 0, findBlocks(file, 0), 1);
    expect(sections).toHaveLength(2);
    expect(sections[0]?.lines.map((l) => l.text)).toEqual(["c", "x", "d"]);
    expect(sections[1]?.lines.map((l) => l.text)).toEqual(["g", "y", "h"]);
  });

  it("never merges blocks from different hunks", () => {
    const text =
      "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n-a\n+b\n c\n@@ -4,2 +4,2 @@\n d\n-e\n+f\n";
    const file = parseDiff(text).files[0];
    if (file === undefined) throw new Error("no file");
    expect(buildSections(file, 0, findBlocks(file, 0), 10)).toHaveLength(2);
  });

  it("uses the old side for a pure deletion with no context", () => {
    const text = "diff --git a/f b/f\n--- a/f\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n";
    const file = parseDiff(text).files[0];
    if (file === undefined) throw new Error("no file");
    const [section] = buildSections(file, 0, findBlocks(file, 0), 3);
    expect(section?.range).toEqual({ side: "old", start: 1, end: 2 });
  });
});

describe("analyze", () => {
  it("counts blocks and lists files without sections (worked example inputs)", async () => {
    const parsed = parseDiff(readFileSync("tests/fixtures/mixed.diff", "utf8"));
    const result = await analyze(parsed, 3);
    expect(result.files).toBe(2);
    expect(result.total).toBe(4);
    expect(result.shown).toBe(3);
    expect(result.hidden).toEqual({ ...EMPTY_HIDDEN, importReorder: 1, renamed: 1 });
    expect(summaryLine(result)).toBe(
      "Showing 3 of 4 changed blocks in 2 files. Hidden: 1 import reorder, 1 renamed.",
    );
    expect(result.listings).toEqual([
      { path: "docs/new-name.md", label: "Renamed: docs/old-name.md -> docs/new-name.md" },
      { path: "logo.png", label: "Binary file" },
    ]);
  });

  it("shows one placeholder for the hidden import block in the focused view (H-10)", async () => {
    const parsed = parseDiff(readFileSync("tests/fixtures/mixed.diff", "utf8"));
    const result = await analyze(parsed, 3);
    const focused = result.sections.find((section) => section.filePath === "src/pricing.ts");
    expect(focused?.rows[0]).toEqual({
      kind: "hidden",
      category: "import-reorder",
      removed: 2,
      added: 2,
      expanded: false,
    });
    expect(focused?.range).toEqual({ side: "new", start: 3, end: 10 });
    expect(focused?.lines.some((line) => line.text.includes("import"))).toBe(false);
  });

  it("labels and shows the hidden lines in the all-changes view", async () => {
    const parsed = parseDiff(readFileSync("tests/fixtures/mixed.diff", "utf8"));
    const result = await analyze(parsed, 3);
    const all = result.allSections.find((section) => section.filePath === "src/pricing.ts");
    expect(all?.rows[0]).toMatchObject({
      kind: "hidden",
      category: "import-reorder",
      expanded: true,
    });
    expect(
      all?.lines.filter((line) => line.kind === "add" && line.text.startsWith("import")),
    ).toHaveLength(2);
    expect(all?.range.start).toBe(1);
  });
});

describe("summaryLine", () => {
  it("formats with and without hidden counts and singular forms", () => {
    expect(
      summaryLine({ total: 2, shown: 1, files: 1, hidden: { ...EMPTY_HIDDEN, importReorder: 1 } }),
    ).toBe("Showing 1 of 2 changed blocks in 1 file. Hidden: 1 import reorder.");
    expect(summaryLine({ total: 1, shown: 1, files: 1, hidden: EMPTY_HIDDEN })).toBe(
      "Showing 1 of 1 changed block in 1 file.",
    );
    expect(
      summaryLine({
        total: 9,
        shown: 2,
        files: 3,
        hidden: { formatting: 3, comment: 1, importReorder: 1, moved: 1, renamed: 1 },
      }),
    ).toBe(
      "Showing 2 of 9 changed blocks in 3 files. Hidden: 3 formatting, 1 comment-only, 1 import reorder, 1 moved, 1 renamed.",
    );
    expect(summaryLine({ total: 0, shown: 0, files: 0, hidden: EMPTY_HIDDEN })).toBe(
      "No changed blocks to show.",
    );
  });
});
