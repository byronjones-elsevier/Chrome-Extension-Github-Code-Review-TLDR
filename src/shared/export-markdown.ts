/** One explained section in the order the reader sees it. */
export interface ExportSection {
  path: string;
  /** First and last line on the new side, when known. */
  lines?: { start: number; end: number } | undefined;
  category: string;
  priority?: number | undefined;
  reason?: string | undefined;
  summary: string;
}

export interface ExportInput {
  repo: string;
  number: number;
  title: string;
  /** "Provider (model)" that wrote the text, or undefined when unknown. */
  by?: string | undefined;
  overview?: string | undefined;
  sections: readonly ExportSection[];
}

/** Escapes characters that Markdown would act on in plain text such as a title or a file name. */
function plain(text: string): string {
  return text
    .replace(/[\\`*_[\]<>#|]/g, (char) => `\\${char}`)
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Model text keeps its backtick code spans; everything outside them has `<`, `>`
 * and `&` written as entities so pasted text can never become HTML.
 */
function modelText(text: string): string {
  return text
    .split(/(`[^`\n]*`)/)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
    )
    .join("");
}

/**
 * The focused diff's explanations as Markdown for a review comment or a notes
 * file. It holds only text the dialog already shows: the summaries, the overview,
 * the paths and the ratings, never the code.
 */
export function buildMarkdown(input: ExportInput): string {
  const out: string[] = [`# ${plain(input.repo)} #${input.number}: ${plain(input.title)}`];
  out.push(
    `> AI-generated${input.by === undefined ? "" : ` by ${plain(input.by)}`}. Check it against the code before relying on it.`,
  );
  if (input.overview !== undefined && input.overview.trim() !== "") {
    out.push("## Overview", modelText(input.overview.trim()));
  }
  out.push("## Sections");
  if (input.sections.length === 0) out.push("No section has an explanation yet.");
  input.sections.forEach((section, index) => {
    const where =
      section.lines === undefined ? "" : ` (lines ${section.lines.start}-${section.lines.end})`;
    const facts = [
      ...(section.priority === undefined
        ? []
        : [
            `- Review priority: ${section.priority}/5${
              section.reason === undefined || section.reason === ""
                ? ""
                : `: ${modelText(section.reason)}`
            }`,
          ]),
      `- Category: ${plain(section.category)}`,
    ];
    out.push(
      `### ${index + 1}. ${plain(section.path)}${where}`,
      facts.join("\n"),
      modelText(section.summary),
    );
  });
  return `${out.join("\n\n")}\n`;
}
