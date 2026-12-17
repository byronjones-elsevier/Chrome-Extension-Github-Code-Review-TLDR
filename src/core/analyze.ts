import { findBlocks, buildSections, filePathOf, type Block, type Section } from "./blocks";
import { EMPTY_HIDDEN, type HiddenCounts } from "./summary";
import type { FileDiff, ParsedDiff } from "./diff-parse";

export interface Listing {
  path: string;
  label: string;
}

export interface Analysis {
  sections: Section[];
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

/** Turns a parsed diff into sections and listings, yielding to the event loop (REQ-PERF-1). */
export async function analyze(parsed: ParsedDiff, contextLines: number): Promise<Analysis> {
  const sections: Section[] = [];
  const listings: Listing[] = [];
  let total = 0;
  let shown = 0;
  let files = 0;
  for (const [index, file] of parsed.files.entries()) {
    if (index > 0 && index % YIELD_EVERY_FILES === 0) await yieldToEventLoop();
    const path = filePathOf(file);
    const blocks: Block[] = file.status === "submodule" ? [] : findBlocks(file, index);
    if (blocks.length > 0) {
      files++;
      total += blocks.length;
      shown += blocks.filter((block) => block.verdict.material).length;
      sections.push(...buildSections(file, index, blocks, contextLines));
    } else {
      listings.push({ path, label: listingLabel(file) });
    }
  }
  for (const skipped of parsed.skipped) {
    listings.push({ path: skipped.path, label: `Skipped: ${skipped.reason}` });
  }
  return { sections, listings, total, shown, files, hidden: { ...EMPTY_HIDDEN } };
}
