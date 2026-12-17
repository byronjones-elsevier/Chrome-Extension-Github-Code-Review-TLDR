import type { Block } from "./blocks";
import { languageFor } from "./languages";
import { lex } from "./lexer";
import { normalize, streamKey } from "./normalize";

export const MIN_MOVE_LINES = 3;

export interface MoveLocation {
  path: string;
  start: number;
  end: number;
}

/** A pure-deletion block matched with an identical pure-addition block (REQ-FILT-5). */
export interface Move {
  from: MoveLocation;
  to: MoveLocation;
  lines: number;
}

interface Candidate {
  block: Block;
  path: string;
  lines: number;
}

/** Equality key of a pure deletion or addition, or null when it cannot be a move. */
function moveKey(path: string, lines: string[]): { key: string; lines: number } | null {
  const nonBlank = lines.filter((line) => line.trim() !== "").length;
  if (nonBlank < MIN_MOVE_LINES) return null;
  try {
    const spec = languageFor(path);
    const result = lex(lines.join("\n"), spec);
    if (result.incomplete || result.tokens.length === 0) return null;
    const tokens = normalize(result.tokens, spec, { dropComments: false, following: null });
    return { key: streamKey(tokens), lines: nonBlank };
  } catch {
    return null;
  }
}

/**
 * Pairs identical pure deletions and additions across the pull request, one to
 * one, preferring the same file. Matched blocks become `move` (section 5.3).
 */
export function detectMoves(entries: readonly { block: Block; path: string }[]): Move[] {
  const deletions = new Map<string, Candidate[]>();
  const additions = new Map<string, Candidate[]>();
  for (const { block, path } of entries) {
    if (!block.verdict.material) continue;
    const pureDeletion = block.removed.length > 0 && block.added.length === 0;
    const pureAddition = block.added.length > 0 && block.removed.length === 0;
    if (!pureDeletion && !pureAddition) continue;
    const found = moveKey(path, pureDeletion ? block.removed : block.added);
    if (found === null) continue;
    const target = pureDeletion ? deletions : additions;
    target.set(found.key, [...(target.get(found.key) ?? []), { block, path, lines: found.lines }]);
  }

  const moves: Move[] = [];
  for (const [key, removed] of deletions) {
    const candidates = additions.get(key);
    if (candidates === undefined) continue;
    const used = new Set<Candidate>();
    for (const from of removed) {
      const match =
        candidates.find((c) => !used.has(c) && c.path === from.path) ??
        candidates.find((c) => !used.has(c));
      const oldRange = from.block.oldRange;
      const newRange = match?.block.newRange;
      if (match === undefined || oldRange === null || newRange === null || newRange === undefined) {
        continue;
      }
      used.add(match);
      from.block.verdict = { material: false, category: "move" };
      match.block.verdict = { material: false, category: "move" };
      moves.push({
        from: { path: from.path, ...oldRange },
        to: { path: match.path, ...newRange },
        lines: from.lines,
      });
    }
  }
  return moves;
}
