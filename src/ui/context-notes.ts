import type { PullContext } from "../ai/orchestrator";

/** The longest value written into one log line; the full text is in the context box. */
const LOG_VALUE_CHARS = 160;

const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > LOG_VALUE_CHARS ? `${flat.slice(0, LOG_VALUE_CHARS)}...` : flat;
};

/** Log lines saying whether the pull request title and description go with each request, and their values. */
export function contextNotes(context: PullContext): string[] {
  const title = !context.titleRequested
    ? "Pull request title: not included (turned off in settings)."
    : context.title === undefined
      ? "Pull request title: not found on this page, so none is sent."
      : `Pull request title: included, "${oneLine(context.title)}".`;
  const description = !context.descriptionRequested
    ? "Pull request description: not included (turned off in settings)."
    : context.description === undefined
      ? "Pull request description: not found on this page, so none is sent."
      : `Pull request description: included (${context.description.length} characters${context.descriptionCut ? ", cut to the limit" : ""}), "${oneLine(context.description)}".`;
  return [title, description];
}
