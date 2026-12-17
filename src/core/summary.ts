export interface HiddenCounts {
  formatting: number;
  comment: number;
  importReorder: number;
  moved: number;
  renamed: number;
}

export interface SummaryInput {
  total: number;
  shown: number;
  files: number;
  hidden: HiddenCounts;
}

export const EMPTY_HIDDEN: HiddenCounts = {
  formatting: 0,
  comment: 0,
  importReorder: 0,
  moved: 0,
  renamed: 0,
};

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/** The dialog's summary line (ENGINEERING.md section 4.4). */
export function summaryLine(input: SummaryInput): string {
  if (input.total === 0) return "No changed blocks to show.";
  const base = `Showing ${input.shown} of ${plural(input.total, "changed block")} in ${plural(input.files, "file")}.`;
  const parts = [
    [input.hidden.formatting, "formatting"],
    [input.hidden.comment, "comment-only"],
    [input.hidden.importReorder, "import reorder"],
    [input.hidden.moved, "moved"],
    [input.hidden.renamed, "renamed"],
  ] as const;
  const listed = parts.filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}`);
  return listed.length === 0 ? base : `${base} Hidden: ${listed.join(", ")}.`;
}
