import type { DiffLine, FileDiff } from "./diff-parse";

/** Secret redaction applied to every outgoing line (ENGINEERING.md section 5.5). A safety net, not a guarantee. */

const BEGIN_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const END_KEY = /-----END [A-Z ]*PRIVATE KEY-----/;

const SIMPLE: readonly (readonly [string, RegExp])[] = [
  ["aws-access-key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g],
  ["slack-token", /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  ["api-key", /sk-[A-Za-z0-9_-]{20,}/g],
];

const ASSIGNED =
  /((?:password|passwd|secret|token|api[_-]?key|authorization)["']?\s*[:=]\s*["'])([^"']{8,})(["'])/gi;

function redactLine(line: string): string {
  let result = line;
  for (const [type, pattern] of SIMPLE) result = result.replace(pattern, `[REDACTED:${type}]`);
  return result.replace(ASSIGNED, (match, head: string, value: string, tail: string) =>
    value.startsWith("[REDACTED:") ? match : `${head}[REDACTED:assigned-secret]${tail}`,
  );
}

/**
 * Redacts a list of lines. A private-key block collapses to one marker on its
 * first line; the remaining lines of the block become empty so line count holds.
 */
export function redactLines(lines: readonly string[]): string[] {
  let inKey = false;
  return lines.map((line) => {
    if (inKey) {
      if (END_KEY.test(line)) inKey = false;
      return "";
    }
    if (BEGIN_KEY.test(line)) {
      inKey = !END_KEY.test(line);
      return "[REDACTED:private-key]";
    }
    return redactLine(line);
  });
}

/**
 * Redacts every hunk of a parsed diff in order, so a private-key block that
 * starts outside a displayed section is still masked inside it. Keyed by the
 * line objects that sections reuse.
 */
export function redactHunks(files: readonly FileDiff[]): WeakMap<DiffLine, string> {
  const redacted = new WeakMap<DiffLine, string>();
  for (const file of files) {
    for (const hunk of file.hunks) {
      const lines = redactLines(hunk.lines.map((line) => line.text));
      hunk.lines.forEach((line, index) => redacted.set(line, lines[index] ?? ""));
    }
  }
  return redacted;
}
