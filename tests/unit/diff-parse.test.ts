import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDiff, unquotePath } from "../../src/core/diff-parse";

const mixed = readFileSync("tests/fixtures/mixed.diff", "utf8");

describe("parseDiff", () => {
  it("parses files, statuses, and hunks from a mixed diff", () => {
    const { files, skipped } = parseDiff(mixed);
    expect(skipped).toEqual([]);
    expect(files.map((f) => [f.status, f.newPath])).toEqual([
      ["modified", "src/pricing.ts"],
      ["renamed", "docs/new-name.md"],
      ["binary", "logo.png"],
      ["modified", "README.md"],
    ]);
    expect(files[1]).toMatchObject({ oldPath: "docs/old-name.md", similarity: 100, hunks: [] });
    expect(files[3]?.hunks).toHaveLength(2);
  });

  it("numbers lines on both sides and ignores the no-newline marker", () => {
    const readme = parseDiff(mixed).files[3];
    const second = readme?.hunks[1];
    expect(second?.oldStart).toBe(20);
    expect(second?.lines.map((l) => l.kind)).toEqual(["ctx", "ctx", "ctx", "del", "add", "ctx"]);
    expect(second?.lines[3]).toMatchObject({ kind: "del", text: "old tail", oldNo: 23 });
    expect(second?.lines[4]).toMatchObject({ kind: "add", text: "new tail", newNo: 23 });
  });

  it("defaults omitted hunk counts to 1", () => {
    const text = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -3 +3 @@\n-a\n+b\n";
    expect(parseDiff(text).files[0]?.hunks[0]?.lines).toHaveLength(2);
  });

  it("treats added, deleted, mode-only, and empty files", () => {
    const text = [
      "diff --git a/new.txt b/new.txt",
      "new file mode 100644",
      "index 0000000..e69de29",
      "diff --git a/gone.txt b/gone.txt",
      "deleted file mode 100644",
      "index e69de29..0000000",
      "--- a/gone.txt",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-bye",
      "diff --git a/run.sh b/run.sh",
      "old mode 100644",
      "new mode 100755",
    ].join("\n");
    const { files } = parseDiff(text);
    expect(files.map((f) => [f.status, f.oldPath, f.newPath, f.hunks.length])).toEqual([
      ["added", null, "new.txt", 0],
      ["deleted", "gone.txt", null, 1],
      ["mode", "run.sh", "run.sh", 0],
    ]);
  });

  it("detects submodule changes", () => {
    const text = [
      "diff --git a/lib b/lib",
      "index 1111111..2222222 160000",
      "--- a/lib",
      "+++ b/lib",
      "@@ -1 +1 @@",
      "-Subproject commit 1111111111111111111111111111111111111111",
      "+Subproject commit 2222222222222222222222222222222222222222",
    ].join("\n");
    expect(parseDiff(text).files[0]?.status).toBe("submodule");
  });

  it("reads paths with spaces and C-quoted escapes", () => {
    const spaced =
      "diff --git a/my dir/a b.ts b/my dir/a b.ts\n--- a/my dir/a b.ts\t\n+++ b/my dir/a b.ts\t\n@@ -1 +1 @@\n-x\n+y\n";
    expect(parseDiff(spaced).files[0]?.newPath).toBe("my dir/a b.ts");
    const quoted =
      'diff --git "a/caf\\303\\251 \\"x\\".ts" "b/caf\\303\\251 \\"x\\".ts"\nindex 1..2 100644\n--- "a/caf\\303\\251 \\"x\\".ts"\n+++ "b/caf\\303\\251 \\"x\\".ts"\n@@ -1 +1 @@\n-x\n+y\n';
    expect(parseDiff(quoted).files[0]?.newPath).toBe('café "x".ts');
  });

  it("uses header paths for a rename without hunks and quotes in rename lines", () => {
    const text =
      'diff --git "a/o\\tld" "b/new"\nsimilarity index 100%\nrename from "o\\tld"\nrename to new\n';
    expect(parseDiff(text).files[0]).toMatchObject({ oldPath: "o\tld", newPath: "new" });
  });

  it("does not mistake hunk content that looks like headers for file boundaries", () => {
    const text =
      "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n--- a/not-a-header\n+++ b/not-a-header\n";
    const file = parseDiff(text).files[0];
    expect(file?.hunks[0]?.lines.map((l) => l.text)).toEqual([
      "-- a/not-a-header",
      "++ b/not-a-header",
    ]);
  });

  it("lists the file cut by the size limit and files beyond the file limit as skipped", () => {
    const cut = parseDiff(mixed, { truncated: true });
    expect(cut.files).toHaveLength(3);
    expect(cut.skipped).toEqual([{ path: "README.md", reason: "Cut off by the diff size limit" }]);
    const limited = parseDiff(mixed, { maxFiles: 2 });
    expect(limited.files).toHaveLength(2);
    expect(limited.skipped.map((s) => s.path)).toEqual(["logo.png", "README.md"]);
  });

  it("returns nothing for empty or non-diff text", () => {
    expect(parseDiff("")).toEqual({ files: [], skipped: [] });
    expect(parseDiff("<html>login</html>")).toEqual({ files: [], skipped: [] });
  });
});

describe("unquotePath", () => {
  it("leaves unquoted paths alone and decodes octal UTF-8", () => {
    expect(unquotePath("plain/path.ts")).toBe("plain/path.ts");
    expect(unquotePath('"\\346\\227\\245.txt"')).toBe("日.txt");
  });
});
