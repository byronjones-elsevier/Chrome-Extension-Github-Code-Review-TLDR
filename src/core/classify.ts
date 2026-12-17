import type { Verdict } from "./blocks";
import type { Filters } from "./filters";
import { importStatements } from "./imports";
import { languageFor } from "./languages";
import { lex, type Token } from "./lexer";
import { normalize, streamKey, type Following } from "./normalize";

export interface BlockText {
  path: string;
  removed: string[];
  added: string[];
  following: Following;
}

const MATERIAL: Verdict = { material: true };

/** Comments that act as instructions to tools, so changing them is never immaterial. */
const DIRECTIVE =
  /^#!|eslint|prettier|istanbul|\bc8\b|@ts-|ts-(?:ignore|expect-error|nocheck|check)|noqa|pylint|mypy|pyright|type:\s|pragma|nosec|go:|\+build|@jsx|@flow|@type|@typedef|webpack|#\s*region|stylelint|coverage|fmt:|rubocop|nolint|spdx|@license|@preserve|-\*-/i;

function commentsOf(tokens: readonly Token[]): string[] {
  return tokens.filter((token) => token.type === "comment").map((token) => token.value);
}

function sameMultiset(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

/**
 * Classifies one change block (ENGINEERING.md section 5.3). Order:
 * formatting, comment-only, import reorder, else material. Move detection runs
 * afterwards over the whole pull request.
 */
export function classifyBlock(input: BlockText, filters: Filters): Verdict {
  try {
    const spec = languageFor(input.path);
    const removed = lex(input.removed.join("\n"), spec);
    const added = lex(input.added.join("\n"), spec);
    if (removed.incomplete || added.incomplete) return MATERIAL;

    const options = { following: input.following };
    const keptRemoved = streamKey(
      normalize(removed.tokens, spec, { ...options, dropComments: false }),
    );
    const keptAdded = streamKey(normalize(added.tokens, spec, { ...options, dropComments: false }));
    const sameWithComments = keptRemoved === keptAdded;
    if (filters.formatting && sameWithComments) {
      return { material: false, category: "formatting" };
    }

    const comments = [...commentsOf(removed.tokens), ...commentsOf(added.tokens)];
    if (comments.some((comment) => DIRECTIVE.test(comment))) return MATERIAL;

    const bareRemoved = normalize(removed.tokens, spec, { ...options, dropComments: true });
    const bareAdded = normalize(added.tokens, spec, { ...options, dropComments: true });
    if (filters.comment && !sameWithComments && streamKey(bareRemoved) === streamKey(bareAdded)) {
      return { material: false, category: "comment" };
    }

    if (
      filters.importReorder &&
      spec.imports !== null &&
      sameMultiset(commentsOf(removed.tokens), commentsOf(added.tokens))
    ) {
      const before = importStatements(bareRemoved, spec.imports);
      const after = importStatements(bareAdded, spec.imports);
      if (before !== null && after !== null && sameMultiset(before, after)) {
        return { material: false, category: "import-reorder" };
      }
    }
    return MATERIAL;
  } catch {
    return MATERIAL;
  }
}
