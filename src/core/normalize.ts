import type { LanguageSpec } from "./languages";
import type { Token } from "./lexer";

/**
 * What follows the block in the file: the first non-blank unchanged line,
 * `undefined` at the end of the file, `null` when it is not known.
 */
export type Following = string | null | undefined;

export interface NormalizeOptions {
  dropComments: boolean;
  following: Following;
}

const TYPE_CODE: Record<Token["type"], string> = {
  ident: "I",
  number: "N",
  string: "S",
  comment: "C",
  punct: "P",
  nl: "L",
  indent: "T",
};

/** Compact comparable form of a token stream. */
export function streamKey(tokens: readonly Token[]): string {
  return tokens.map((token) => TYPE_CODE[token.type] + token.value).join("\u0001");
}

const STRUCTURE = new Set<Token["type"]>(["nl", "indent", "comment"]);

function nextCode(tokens: readonly Token[], index: number): Token | undefined {
  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token !== undefined && !STRUCTURE.has(token.type)) return token;
  }
  return undefined;
}

function prevCodeIndex(tokens: readonly Token[], index: number): number {
  for (let i = index - 1; i >= 0; i--) {
    const token = tokens[i];
    if (token !== undefined && !STRUCTURE.has(token.type)) return i;
  }
  return -1;
}

const HAZARD_PUNCT_START = new Set("([+-*/<.,?:=%&|^>");
const HAZARD_WORDS = new Set(["in", "instanceof", "of", "as", "satisfies"]);

/** A next token that would continue the statement if the `;` were missing. */
function continuesStatement(token: Token): boolean {
  if (token.type === "punct") {
    return HAZARD_PUNCT_START.has(token.value.charAt(0)) || token.value.startsWith("!=");
  }
  if (token.type === "string") return token.value.startsWith("`");
  return token.type === "ident" && HAZARD_WORDS.has(token.value);
}

function textContinuesStatement(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.startsWith("//") || trimmed.startsWith("/*")) return false;
  const first = trimmed.charAt(0);
  if (HAZARD_PUNCT_START.has(first) || first === "`" || trimmed.startsWith("!=")) return true;
  const word = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(trimmed)?.[0];
  return word !== undefined && HAZARD_WORDS.has(word);
}

const BLOCK_KEYWORDS = new Set(["if", "for", "while", "with"]);

/** True when removing this `;` could change an empty statement into a different one. */
function guardsEmptyStatement(tokens: readonly Token[], index: number): boolean {
  const previousIndex = prevCodeIndex(tokens, index);
  const previous = tokens[previousIndex];
  if (previous === undefined) return false;
  if (previous.type === "ident") return previous.value === "else" || previous.value === "do";
  if (previous.type !== "punct" || previous.value !== ")") return false;
  let depth = 0;
  for (let i = previousIndex; i >= 0; i--) {
    const token = tokens[i];
    if (token?.type !== "punct") continue;
    if (token.value === ")") depth++;
    else if (token.value === "(") {
      depth--;
      if (depth === 0) {
        const keyword = tokens[prevCodeIndex(tokens, i)];
        return keyword?.type === "ident" && BLOCK_KEYWORDS.has(keyword.value);
      }
    }
  }
  return true;
}

function semicolonIsOptional(
  tokens: readonly Token[],
  index: number,
  spec: LanguageSpec,
  following: Following,
): boolean {
  if (spec.optionalSemi === "none") return false;
  const token = tokens[index];
  if (token === undefined) return false;
  const next = nextCode(tokens, index);
  const beforeClose = next?.type === "punct" && next.value === "}";
  let removable = beforeClose;
  if (!removable && spec.optionalSemi === "eol") {
    if (next === undefined) {
      removable =
        following === undefined || (following !== null && !textContinuesStatement(following));
    } else if (next.line !== token.endLine) {
      removable = !continuesStatement(next);
    }
  }
  return removable && !guardsEmptyStatement(tokens, index);
}

function commaIsOptional(
  tokens: readonly Token[],
  index: number,
  spec: LanguageSpec,
  following: Following,
): boolean {
  if (spec.trailingComma === "none") return false;
  const next = nextCode(tokens, index);
  let closer: string;
  if (next !== undefined) {
    closer = next.type === "punct" ? next.value : "";
  } else {
    closer = typeof following === "string" ? following.trim().charAt(0) : "";
  }
  if (closer !== ")" && closer !== "]" && closer !== "}") return false;
  if (closer === ")" && spec.trailingComma === "no-paren") return false;
  const previous = tokens[prevCodeIndex(tokens, index)];
  return !(previous?.type === "punct" && (previous.value === "[" || previous.value === ","));
}

function canonicalString(token: Token): Token {
  const quote = token.value.charAt(0);
  if (quote !== '"' && quote !== "'") return token;
  const triple = token.value.length >= 6 && token.value.startsWith(quote.repeat(3));
  const width = triple ? 3 : 1;
  if (token.value.length < width * 2) return token;
  const body = token.value.slice(width, token.value.length - width);
  if (body.includes("\\")) return token;
  return { ...token, value: (triple ? "\u0002" : "\u0001") + body };
}

/** Removes comment tokens' leftovers: empty lines and indentation with no code. */
function collapseStructure(tokens: Token[]): Token[] {
  const result: Token[] = [];
  for (const token of tokens) {
    if (token.type !== "nl") {
      result.push(token);
      continue;
    }
    if (result.at(-1)?.type === "indent") result.pop();
    const last = result.at(-1);
    if (last === undefined || last.type === "nl") continue;
    result.push(token);
  }
  if (result.at(-1)?.type === "indent") result.pop();
  return result;
}

/** Applies the language's level 2 normalizations and optional comment removal (section 5.2). */
export function normalize(
  tokens: readonly Token[],
  spec: LanguageSpec,
  options: NormalizeOptions,
): Token[] {
  const result: Token[] = [];
  tokens.forEach((token, index) => {
    if (token.type === "comment") {
      if (!options.dropComments) result.push(token);
      return;
    }
    if (token.type === "punct" && token.value === ";") {
      if (!semicolonIsOptional(tokens, index, spec, options.following)) result.push(token);
      return;
    }
    if (token.type === "punct" && token.value === ",") {
      if (!commaIsOptional(tokens, index, spec, options.following)) result.push(token);
      return;
    }
    result.push(spec.quoteEquiv && token.type === "string" ? canonicalString(token) : token);
  });
  return options.dropComments ? collapseStructure(result) : result;
}
