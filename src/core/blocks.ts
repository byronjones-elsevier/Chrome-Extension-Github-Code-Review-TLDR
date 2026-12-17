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
  /** Old and new line numbers covered by the removed and added lines. */
  oldRange: NumberRange | null;
  newRange: NumberRange | null;
  verdict: Verdict;
}

export interface NumberRange {
  start: number;
  end: number;
}

export interface LineRange {
  side: "new" | "old";
  start: number;
  end: number;
}

/**
 * One displayed row of a section. A `hidden` row stands for an immaterial block:
 * a one-line placeholder in the focused view, or the label above its lines when
 * hidden changes are shown (`expanded`).
 */
export type SectionRow =
  | { kind: "line"; line: DiffLine }
  | {
      kind: "hidden";
      category: Category;
      removed: number;
      added: number;
      expanded: boolean;
    };

/** A group of material blocks with surrounding context (REQ-DIFF-3). */
export interface Section {
  key: string;
  fileIndex: number;
  hunkIndex: number;
  filePath: string;
  /** The path before a rename or move, so exclude rules can check both names. */
  oldPath: string | null;
  /** Range of the displayed lines (hidden blocks excluded in the focused view). */
  range: LineRange;
  /** The displayed lines, without placeholder rows. */
  lines: DiffLine[];
  rows: SectionRow[];
  blocks: Block[];
}

export function filePathOf(file: FileDiff): string {
  return file.newPath ?? file.oldPath ?? "(unknown path)";
}

function widen(range: NumberRange | null, value: number | undefined): NumberRange | null {
  if (value === undefined) return range;
  if (range === null) return { start: value, end: value };
  return { start: Math.min(range.start, value), end: Math.max(range.end, value) };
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
          oldRange: null,
          newRange: null,
          verdict: { material: true },
        };
        blocks.push(current);
      }
      current.end = index + 1;
      if (line.kind === "del") {
        current.removed.push(line.text);
        current.oldRange = widen(current.oldRange, line.oldNo);
      } else {
        current.added.push(line.text);
        current.newRange = widen(current.newRange, line.newNo);
      }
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
 * Groups blocks of one file into sections. Blocks merge when the unchanged gap
 * between them is at most `2 * contextLines`; blocks in different hunks never
 * merge because the lines between hunks are unknown.
 *
 * With `includeHidden` false (the focused view) only material blocks anchor a
 * section and immaterial blocks inside a window collapse to one placeholder
 * row. With it true every block anchors a section and immaterial blocks show
 * their lines under a category label (REQ-DIFF-6, REQ-FILT-7).
 */
export function buildSections(
  file: FileDiff,
  fileIndex: number,
  blocks: Block[],
  contextLines: number,
  includeHidden = false,
): Section[] {
  const anchors = blocks.filter((block) => includeHidden || block.verdict.material);
  const groups: Block[][] = [];
  for (const block of anchors) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    if (
      group !== undefined &&
      previous !== undefined &&
      previous.hunkIndex === block.hunkIndex &&
      unchangedBetween(blocks, previous, block) <= 2 * contextLines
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
    const inHunk = blocks.filter((block) => block.hunkIndex === first.hunkIndex);
    let from = Math.max(0, first.start - contextLines);
    let to = Math.min(hunk.lines.length, last.end + contextLines);
    for (const block of inHunk) {
      if (block.start < from && from < block.end) from = block.start;
      if (block.start < to && to < block.end) to = block.end;
    }
    const rows: SectionRow[] = [];
    for (let index = from; index < to; index++) {
      const covering = inHunk.find((block) => block.start <= index && index < block.end);
      if (covering !== undefined && !covering.verdict.material) {
        if (index === covering.start) {
          rows.push({
            kind: "hidden",
            category: covering.verdict.category,
            removed: covering.removed.length,
            added: covering.added.length,
            expanded: includeHidden,
          });
        }
        if (!includeHidden) continue;
      }
      const line = hunk.lines[index];
      if (line !== undefined) rows.push({ kind: "line", line });
    }
    const lines = rows.flatMap((row) => (row.kind === "line" ? [row.line] : []));
    return [
      {
        key: `${fileIndex}:${first.hunkIndex}:${first.start}`,
        fileIndex,
        hunkIndex: first.hunkIndex,
        filePath: filePathOf(file),
        oldPath: file.oldPath,
        range: rangeOf(lines),
        lines,
        rows,
        blocks: group,
      },
    ];
  });
}

/** Unchanged lines between two blocks; lines of immaterial blocks in between do not count. */
function unchangedBetween(blocks: Block[], previous: Block, next: Block): number {
  let between = next.start - previous.end;
  for (const block of blocks) {
    if (
      block !== previous &&
      block !== next &&
      block.start >= previous.end &&
      block.end <= next.start
    ) {
      between -= block.end - block.start;
    }
  }
  return between;
}
