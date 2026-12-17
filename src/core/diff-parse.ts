export type LineKind = "ctx" | "add" | "del";

export interface DiffLine {
  kind: LineKind;
  text: string;
  oldNo?: number;
  newNo?: number;
}

export interface Hunk {
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

export type FileStatus =
  "added" | "deleted" | "modified" | "renamed" | "binary" | "mode" | "submodule";

export interface FileDiff {
  oldPath: string | null;
  newPath: string | null;
  status: FileStatus;
  similarity?: number;
  hunks: Hunk[];
}

export interface SkippedFile {
  path: string;
  reason: string;
}

export interface ParsedDiff {
  files: FileDiff[];
  skipped: SkippedFile[];
}

export interface ParseOptions {
  /** True when the text was cut at the size limit, so its last file is incomplete. */
  truncated?: boolean;
  /** Files beyond this count are listed as skipped instead of parsed. */
  maxFiles?: number;
}

const FILE_HEADER = "diff --git ";
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Decodes a C-quoted git path (`"a/caf\303\251"`); unquoted input is returned unchanged. */
export function unquotePath(raw: string): string {
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) {
    return raw;
  }
  const inner = raw.slice(1, -1);
  const encoder = new TextEncoder();
  const bytes: number[] = [];
  const simple: Record<string, number> = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11 };
  for (let i = 0; i < inner.length; i++) {
    const ch = inner.charAt(i);
    if (ch !== "\\") {
      bytes.push(...encoder.encode(ch));
      continue;
    }
    i++;
    const next = inner.charAt(i);
    const octal = /^[0-7]{1,3}/.exec(inner.slice(i, i + 3));
    if (octal !== null) {
      bytes.push(parseInt(octal[0], 8));
      i += octal[0].length - 1;
    } else if (next in simple) {
      bytes.push(simple[next] ?? 0);
    } else {
      bytes.push(...encoder.encode(next));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function stripPrefix(path: string, prefix: "a/" | "b/"): string {
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** Reads one token that is either a C-quoted string or a run of non-space characters. */
function readToken(text: string, from: number): { token: string; next: number } {
  if (text.charAt(from) === '"') {
    let i = from + 1;
    while (i < text.length && text.charAt(i) !== '"') {
      i += text.charAt(i) === "\\" ? 2 : 1;
    }
    return { token: text.slice(from, i + 1), next: i + 1 };
  }
  const end = text.indexOf(" ", from);
  const stop = end === -1 ? text.length : end;
  return { token: text.slice(from, stop), next: stop };
}

/** Extracts the two paths from the `diff --git a/x b/y` line, or null when ambiguous. */
function headerPaths(rest: string): [string, string] | null {
  if (rest.includes('"')) {
    const first = readToken(rest, 0);
    const second = readToken(rest, first.next + 1);
    if (first.token === "" || second.token === "") return null;
    return [
      stripPrefix(unquotePath(first.token), "a/"),
      stripPrefix(unquotePath(second.token), "b/"),
    ];
  }
  // Unquoted: "a/P b/P" when both sides are the same path, which is the only
  // case where a path may contain spaces unambiguously.
  const length = (rest.length - 5) / 2;
  if (Number.isInteger(length) && length > 0) {
    const left = rest.slice(2, 2 + length);
    const right = rest.slice(5 + length);
    if (rest.startsWith("a/") && rest.slice(2 + length, 5 + length) === " b/" && left === right) {
      return [left, right];
    }
  }
  const space = rest.indexOf(" b/");
  if (rest.startsWith("a/") && space !== -1 && rest.indexOf(" b/", space + 1) === -1) {
    return [rest.slice(2, space), rest.slice(space + 3)];
  }
  return null;
}

/** Parses a `---`/`+++` line value; `/dev/null` becomes null. */
function markerPath(value: string, prefix: "a/" | "b/"): string | null {
  const [path = ""] = value.split("\t");
  if (path === "/dev/null") return null;
  return stripPrefix(unquotePath(path), prefix);
}

function parseHunks(chunk: string[], from: number): Hunk[] {
  const hunks: Hunk[] = [];
  let j = from;
  while (j < chunk.length) {
    const match = HUNK_HEADER.exec(chunk[j] ?? "");
    if (match === null) {
      j++;
      continue;
    }
    const oldStart = Number(match[1]);
    const newStart = Number(match[3]);
    let oldRemaining = match[2] === undefined ? 1 : Number(match[2]);
    let newRemaining = match[4] === undefined ? 1 : Number(match[4]);
    let oldNo = oldStart;
    let newNo = newStart;
    const lines: DiffLine[] = [];
    j++;
    while (j < chunk.length && (oldRemaining > 0 || newRemaining > 0)) {
      const line = chunk[j] ?? "";
      const marker = line.charAt(0);
      if (marker === "\\") {
        j++;
        continue;
      }
      if (marker === "-") {
        lines.push({ kind: "del", text: line.slice(1), oldNo: oldNo++ });
        oldRemaining--;
      } else if (marker === "+") {
        lines.push({ kind: "add", text: line.slice(1), newNo: newNo++ });
        newRemaining--;
      } else {
        // A context line; some tools strip the single space of an empty one.
        lines.push({ kind: "ctx", text: line.slice(1), oldNo: oldNo++, newNo: newNo++ });
        oldRemaining--;
        newRemaining--;
      }
      j++;
    }
    while (j < chunk.length && (chunk[j] ?? "").startsWith("\\")) j++;
    hunks.push({ oldStart, newStart, lines });
  }
  return hunks;
}

function parseFile(chunk: string[]): FileDiff {
  const first = (chunk[0] ?? "").slice(FILE_HEADER.length).trimEnd();
  const fromHeader = headerPaths(first);
  let oldPath: string | null | undefined;
  let newPath: string | null | undefined;
  let renameFrom: string | undefined;
  let renameTo: string | undefined;
  let similarity: number | undefined;
  let isNew = false;
  let isDeleted = false;
  let isBinary = false;
  let sawMode = false;
  let j = 1;
  for (; j < chunk.length; j++) {
    const line = (chunk[j] ?? "").trimEnd();
    if (line.startsWith("@@")) break;
    if (line.startsWith("new file mode")) isNew = true;
    else if (line.startsWith("deleted file mode")) isDeleted = true;
    else if (line.startsWith("old mode") || line.startsWith("new mode")) sawMode = true;
    else if (line.startsWith("similarity index ")) similarity = parseInt(line.slice(17), 10);
    else if (line.startsWith("rename from ")) renameFrom = unquotePath(line.slice(12));
    else if (line.startsWith("rename to ")) renameTo = unquotePath(line.slice(10));
    else if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch"))
      isBinary = true;
    else if (line.startsWith("--- ")) oldPath = markerPath((chunk[j] ?? "").slice(4), "a/");
    else if (line.startsWith("+++ ")) newPath = markerPath((chunk[j] ?? "").slice(4), "b/");
  }
  const hunks = parseHunks(chunk, j);

  const resolvedOld = renameFrom ?? (oldPath !== undefined ? oldPath : (fromHeader?.[0] ?? null));
  const resolvedNew = renameTo ?? (newPath !== undefined ? newPath : (fromHeader?.[1] ?? null));

  const isSubmodule = hunks.some((hunk) =>
    hunk.lines.some((line) => line.kind !== "ctx" && line.text.startsWith("Subproject commit ")),
  );
  let status: FileStatus = "modified";
  if (isBinary) status = "binary";
  else if (isSubmodule) status = "submodule";
  else if (renameFrom !== undefined || renameTo !== undefined) status = "renamed";
  else if (isNew) status = "added";
  else if (isDeleted) status = "deleted";
  else if (sawMode && hunks.length === 0) status = "mode";

  const file: FileDiff = {
    oldPath: status === "added" ? null : resolvedOld,
    newPath: status === "deleted" ? null : resolvedNew,
    status,
    hunks,
  };
  if (similarity !== undefined && !Number.isNaN(similarity)) file.similarity = similarity;
  return file;
}

function chunkStarts(lines: string[]): number[] {
  const starts: number[] = [];
  lines.forEach((line, index) => {
    if (line.startsWith(FILE_HEADER)) starts.push(index);
  });
  return starts;
}

function displayPath(chunk: string[]): string {
  const paths = headerPaths((chunk[0] ?? "").slice(FILE_HEADER.length).trimEnd());
  return paths?.[1] ?? (chunk[0] ?? "").slice(FILE_HEADER.length);
}

/**
 * Parses the extended unified diff format produced by `git diff` (REQ-DIFF-1).
 * Lenient by design: unknown header lines are ignored.
 */
export function parseDiff(text: string, options: ParseOptions = {}): ParsedDiff {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const starts = chunkStarts(lines);
  const files: FileDiff[] = [];
  const skipped: SkippedFile[] = [];
  starts.forEach((start, index) => {
    const end = starts[index + 1] ?? lines.length;
    const chunk = lines.slice(start, end);
    const isLast = index === starts.length - 1;
    if (options.truncated === true && isLast) {
      skipped.push({ path: displayPath(chunk), reason: "Cut off by the diff size limit" });
    } else if (options.maxFiles !== undefined && files.length >= options.maxFiles) {
      skipped.push({
        path: displayPath(chunk),
        reason: `Beyond the ${options.maxFiles} file limit`,
      });
    } else {
      files.push(parseFile(chunk));
    }
  });
  return { files, skipped };
}
