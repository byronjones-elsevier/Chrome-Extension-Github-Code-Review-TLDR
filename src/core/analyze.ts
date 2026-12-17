import { findBlocks, buildSections, filePathOf, type Block, type Section } from "./blocks";
import { classifyBlock } from "./classify";
import type { FileDiff, ParsedDiff } from "./diff-parse";
import { DEFAULT_FILTERS, type Filters } from "./filters";
import { detectMoves, type Move } from "./moves";
import type { Following } from "./normalize";
import { EMPTY_HIDDEN, type HiddenCounts } from "./summary";

export interface Listing {
  path: string;
  label: string;
}

export interface Analysis {
  /** The focused view: material blocks only, immaterial ones as placeholders. */
  sections: Section[];
  /** The "Show hidden changes" view: every block, immaterial ones labeled. */
  allSections: Section[];
  moves: Move[];
  /** Files shown only as a one-line entry, with the reason (REQ-DIFF-5). */
  listings: Listing[];
  total: number;
  shown: number;
  files: number;
  hidden: HiddenCounts;
}

const YIELD_EVERY_FILES = 20;

function listingLabel(file: FileDiff): string {
  switch (file.status) {
    case "binary":
      return "Binary file";
    case "mode":
      return "Mode change";
    case "submodule":
      return "Submodule change";
    case "renamed":
      return `Renamed: ${file.oldPath ?? "?"} -> ${file.newPath ?? "?"}`;
    case "added":
      return "Empty file";
    default:
      return "No content changes";
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The first non-blank unchanged line after a block, for level 2 normalization. */
function followingText(file: FileDiff, block: Block): Following {
  const lines = file.hunks[block.hunkIndex]?.lines ?? [];
  for (let index = block.end; index < lines.length; index++) {
    const line = lines[index];
    if (line === undefined || line.kind !== "ctx") return null;
    if (line.text.trim() !== "") return line.text;
  }
  return undefined;
}

function classifyBlocks(file: FileDiff, blocks: Block[], filters: Filters): void {
  const path = filePathOf(file);
  for (const block of blocks) {
    block.verdict = classifyBlock(
      {
        path,
        removed: block.removed,
        added: block.added,
        following: followingText(file, block),
      },
      filters,
    );
  }
}

function countHidden(blocks: Block[], hidden: HiddenCounts): void {
  for (const block of blocks) {
    if (block.verdict.material) continue;
    switch (block.verdict.category) {
      case "formatting":
        hidden.formatting++;
        break;
      case "comment":
        hidden.comment++;
        break;
      case "import-reorder":
        hidden.importReorder++;
        break;
      case "move":
        hidden.moved++;
        break;
      case "rename":
        hidden.renamed++;
        break;
    }
  }
}

function isPureRename(file: FileDiff): boolean {
  return file.status === "renamed" && file.similarity === 100 && file.hunks.length === 0;
}

/**
 * Turns a parsed diff into sections and listings, yielding to the event loop
 * (REQ-PERF-1). Classification is per block, then moves are matched across the
 * whole pull request, then sections are built for both views.
 */
export async function analyze(
  parsed: ParsedDiff,
  contextLines: number,
  filters: Filters = DEFAULT_FILTERS,
): Promise<Analysis> {
  const listings: Listing[] = [];
  const perFile: { file: FileDiff; index: number; blocks: Block[] }[] = [];
  const hidden: HiddenCounts = { ...EMPTY_HIDDEN };
  for (const [index, file] of parsed.files.entries()) {
    if (index > 0 && index % YIELD_EVERY_FILES === 0) await yieldToEventLoop();
    const blocks: Block[] = file.status === "submodule" ? [] : findBlocks(file, index);
    if (blocks.length > 0) {
      classifyBlocks(file, blocks, filters);
      perFile.push({ file, index, blocks });
    } else {
      listings.push({ path: filePathOf(file), label: listingLabel(file) });
      if (filters.renames && isPureRename(file)) hidden.renamed++;
    }
  }
  for (const skipped of parsed.skipped) {
    listings.push({ path: skipped.path, label: `Skipped: ${skipped.reason}` });
  }

  const moves = filters.moves
    ? detectMoves(
        perFile.flatMap(({ file, blocks }) =>
          blocks.map((block) => ({ block, path: filePathOf(file) })),
        ),
      )
    : [];

  const sections: Section[] = [];
  const allSections: Section[] = [];
  let total = 0;
  let shown = 0;
  for (const { file, index, blocks } of perFile) {
    total += blocks.length;
    shown += blocks.filter((block) => block.verdict.material).length;
    countHidden(blocks, hidden);
    sections.push(...buildSections(file, index, blocks, contextLines));
    allSections.push(...buildSections(file, index, blocks, contextLines, true));
  }
  return {
    sections,
    allSections,
    moves,
    listings,
    total,
    shown,
    files: perFile.length,
    hidden,
  };
}
