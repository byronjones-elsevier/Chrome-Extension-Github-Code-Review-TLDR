import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// CHANGELOG.md entries must hold no facts that come from git (coding.md): pull
// request numbers, commit ids, or merge times. `npm run changelog:status`
// prints them from git instead.
describe("CHANGELOG.md", () => {
  const text = readFileSync("CHANGELOG.md", "utf8");

  it("has no pull request numbers", () => {
    expect(text).not.toMatch(/(^|\s)#\d+\b/);
    expect(text).not.toMatch(/\b(PR|pull request)\s*#?\d+/i);
  });

  it("has no commit ids", () => {
    expect(text).not.toMatch(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/);
  });
});
