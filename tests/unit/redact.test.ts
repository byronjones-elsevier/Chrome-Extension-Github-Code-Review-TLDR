import { describe, expect, it } from "vitest";
import { isExcluded } from "../../src/core/glob";
import { redactHunks, redactLines } from "../../src/core/redact";
import { DEFAULT_EXCLUDE_GLOBS } from "../../src/shared/exclude-globs";

describe("redactLines (section 5.5)", () => {
  it.each([
    ["aws-access-key", "key = AKIAIOSFODNN7EXAMPLE;"],
    ["github-token", `t = ghp_${"a".repeat(36)}`],
    ["slack-token", "xoxb-1234567890-abcdef"],
    ["jwt", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123_-xyz"],
    ["api-key", `const k = "sk-${"x".repeat(24)}"`],
  ])("redacts %s", (type, line) => {
    const [out] = redactLines([line]);
    expect(out).toContain(`[REDACTED:${type}]`);
  });

  it("redacts only the value of an assigned secret", () => {
    expect(redactLines(['password: "hunter2hunter2"'])).toEqual([
      'password: "[REDACTED:assigned-secret]"',
    ]);
    expect(redactLines(["const token = 'short'"])).toEqual(["const token = 'short'"]);
  });

  it("redacts a quoted property name in JSON", () => {
    expect(redactLines(['  "password": "hunter2hunter2",'])).toEqual([
      '  "password": "[REDACTED:assigned-secret]",',
    ]);
  });

  it("masks a key body across a whole hunk even when a section starts inside it", () => {
    const lines = ["-----BEGIN PRIVATE KEY-----", "MIIEvQ", "-----END PRIVATE KEY-----"].map(
      (text) => ({ kind: "add" as const, text, newNo: 1 }),
    );
    const redacted = redactHunks([
      {
        oldPath: null,
        newPath: "k.txt",
        status: "added",
        hunks: [{ oldStart: 0, newStart: 1, lines }],
      },
    ]);
    expect(lines.map((line) => redacted.get(line))).toEqual(["[REDACTED:private-key]", "", ""]);
  });

  it("keeps the first marker when a secret sits in an assignment", () => {
    expect(redactLines([`const apiKey = "sk-${"z".repeat(30)}";`])).toEqual([
      'const apiKey = "[REDACTED:api-key]";',
    ]);
  });

  it("collapses a private key block and keeps the line count", () => {
    const lines = [
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIEabc",
      "-----END RSA PRIVATE KEY-----",
      "x = 1",
    ];
    expect(redactLines(lines)).toEqual(["[REDACTED:private-key]", "", "", "x = 1"]);
  });

  it("leaves ordinary code alone", () => {
    const code = ["const sky = 1;", "// skip this task-list", "return a.token.length;"];
    expect(redactLines(code)).toEqual(code);
  });
});

describe("isExcluded", () => {
  it("matches the default exclude globs", () => {
    for (const path of [
      ".env",
      "app/.env.local",
      "certs/server.pem",
      "a/b/secrets/x.txt",
      "package-lock.json",
      "web/pnpm-lock.yaml",
      "dist/app.min.js",
      "dist/app.js.map",
    ]) {
      expect(isExcluded(path, DEFAULT_EXCLUDE_GLOBS), path).toBe(true);
    }
  });

  it("does not match ordinary files", () => {
    for (const path of ["src/app.ts", "docs/secrets-policy.md", "envelope.ts", "lock.ts"]) {
      expect(isExcluded(path, DEFAULT_EXCLUDE_GLOBS), path).toBe(false);
    }
  });

  it("supports * and ? within one path segment", () => {
    expect(isExcluded("a/b.ts", ["a/*.ts"])).toBe(true);
    expect(isExcluded("a/c/b.ts", ["a/*.ts"])).toBe(false);
    expect(isExcluded("a/b.ts", ["a/?.ts"])).toBe(true);
  });
});
