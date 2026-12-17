import type { DiffLine, FileDiff } from "./diff-parse";

export type Category = "formatting" | "comment" | "import-reorder" | "move" | "rename";

export type Verdict = { material: true } | { material: false; category: Category };

/** A maximal run of added or removed lines inside one hunk (REQ-DIFF-2). */
export interface Block {
  fileIndex: number;
  hunkIndex: number;
  /** Index of the first line in the hunk's `lines`. */
  start: number;
  /** Index one past the last line. */
  end: number;
  removed: string[];
  added: string[];
  verdict: Verdict;
}

export interface LineRange {
  side: "new" | "old";
  start: number;
  end: number;
}

/** A group of material blocks with surrounding context (REQ-DIFF-3). */
export interface Section {
  key: string;
  fileIndex: number;
  hunkIndex: number;
  filePath: string;
  range: LineRange;
  lines: DiffLine[];
  blocks: Block[];
}

export function filePathOf(file: FileDiff): string {
  return file.newPath ?? file.oldPath ?? "(unknown path)";
}

/** Finds every change block in one file. All verdicts start as material. */
export function findBlocks(file: FileDiff, fileIndex: number): Block[] {
  const blocks: Block[] = [];
  file.hunks.forEach((hunk, hunkIndex) => {
    let current: Block | null = null;
    hunk.lines.forEach((line, index) => {
      if (line.kind === "ctx") {
        current = null;
        return;
      }
      if (current === null) {
        current = {
          fileIndex,
          hunkIndex,
          start: index,
          end: index,
          removed: [],
          added: [],
          verdict: { material: true },
        };
        blocks.push(current);
      }
      current.end = index + 1;
      (line.kind === "del" ? current.removed : current.added).push(line.text);
    });
  });
  return blocks;
}

function rangeOf(lines: DiffLine[]): LineRange {
  const newNumbers = lines.flatMap((line) => (line.newNo === undefined ? [] : [line.newNo]));
  if (newNumbers.length > 0) {
    return { side: "new", start: Math.min(...newNumbers), end: Math.max(...newNumbers) };
  }
  const oldNumbers = lines.flatMap((line) => (line.oldNo === undefined ? [] : [line.oldNo]));
  return { side: "old", start: Math.min(...oldNumbers), end: Math.max(...oldNumbers) };
}

/**
 * Groups the material blocks of one file into sections. Blocks merge when the
 * unchanged gap between them is at most `2 * contextLines`; blocks in different
 * hunks never merge because the lines between hunks are unknown.
 */
export function buildSections(
  file: FileDiff,
  fileIndex: number,
  blocks: Block[],
  contextLines: number,
): Section[] {
  const material = blocks.filter((block) => block.verdict.material);
  const groups: Block[][] = [];
  for (const block of material) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    if (
      group !== undefined &&
      previous !== undefined &&
      previous.hunkIndex === block.hunkIndex &&
      block.start - previous.end <= 2 * contextLines
    ) {
      group.push(block);
    } else {
      groups.push([block]);
    }
  }
  return groups.flatMap((group) => {
    const first = group[0];
    const last = group.at(-1);
    const hunk = first === undefined ? undefined : file.hunks[first.hunkIndex];
    if (first === undefined || last === undefined || hunk === undefined) return [];
    const from = Math.max(0, first.start - contextLines);
    const to = Math.min(hunk.lines.length, last.end + contextLines);
    const lines = hunk.lines.slice(from, to);
    return [
      {
        key: `${fileIndex}:${first.hunkIndex}:${first.start}`,
        fileIndex,
        hunkIndex: first.hunkIndex,
        filePath: filePathOf(file),
        range: rangeOf(lines),
        lines,
        blocks: group,
      },
    ];
  });
}
