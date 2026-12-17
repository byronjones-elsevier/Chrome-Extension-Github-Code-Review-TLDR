import type { LanguageSpec } from "./languages";

export type TokenType = "ident" | "number" | "string" | "comment" | "punct" | "nl" | "indent";

export interface Token {
  type: TokenType;
  value: string;
  /** Zero-based line where the token starts. */
  line: number;
  /** Zero-based line where the token ends. */
  endLine: number;
}

export interface LexResult {
  tokens: Token[];
  /** The text ended inside a string or block comment (REQ-FILT-6). */
  incomplete: boolean;
}

const OPERATOR_CHARS = new Set("+-*/%<>=!&|^~?:.@#\\");
const IDENT_START = /[\p{L}_$]/u;
const IDENT_PART = /[\p{L}\p{N}_$]/u;
const DIGIT = /[0-9]/;
const NUMBER_PART = /[\p{L}\p{N}_.]/u;
const SPACE = /\s/;

function countNewlines(text: string): number {
  let count = 0;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) count++;
  return count;
}

interface Scanned {
  end: number;
  closed: boolean;
}

function scanQuoted(
  text: string,
  start: number,
  quote: string,
  escapes: boolean,
  multiline: boolean,
): Scanned {
  let j = start + quote.length;
  while (j < text.length) {
    const ch = text.charAt(j);
    if (escapes && ch === "\\") {
      j += 2;
      continue;
    }
    if (text.startsWith(quote, j)) return { end: j + quote.length, closed: true };
    if (ch === "\n" && !multiline) return { end: j, closed: false };
    j++;
  }
  return { end: text.length, closed: false };
}

/**
 * Scans one side of a block into tokens (ENGINEERING.md section 5.2). The lexer
 * is deliberately small: it only needs to separate code from strings and
 * comments and to keep operators distinct, not to parse the language.
 */
export function lex(source: string, spec: LanguageSpec): LexResult {
  const text = source.replace(/\r\n/g, "\n");
  const tokens: Token[] = [];
  let incomplete = false;
  let line = 0;
  let lineHasToken = false;
  let lineStart = true;
  let i = 0;

  const push = (type: TokenType, value: string, startLine: number): void => {
    tokens.push({ type, value, line: startLine, endLine: line });
    lineHasToken = true;
  };
  const commentStartsAt = (at: number): boolean =>
    spec.blockComments.some(([open]) => text.startsWith(open, at)) ||
    (spec.lineComments.some((prefix) => text.startsWith(prefix, at)) &&
      text.charAt(at - 1) !== "\\");

  while (i < text.length) {
    const c = text.charAt(i);
    if (c === "\n") {
      if (spec.whitespace !== "free" && lineHasToken) push("nl", "\n", line);
      line++;
      i++;
      lineStart = true;
      lineHasToken = false;
      continue;
    }
    if (lineStart && spec.whitespace === "indent") {
      lineStart = false;
      let column = 0;
      let j = i;
      while (j < text.length && (text.charAt(j) === " " || text.charAt(j) === "\t")) {
        column += text.charAt(j) === "\t" ? 4 : 1;
        j++;
      }
      while (j < text.length && text.charAt(j) === "\r") j++;
      i = j;
      if (i < text.length && text.charAt(i) !== "\n") push("indent", String(column), line);
      continue;
    }
    lineStart = false;
    if (SPACE.test(c)) {
      i++;
      continue;
    }

    const startLine = line;
    const block = spec.blockComments.find(([open]) => text.startsWith(open, i));
    if (block !== undefined) {
      const close = text.indexOf(block[1], i + block[0].length);
      const end = close < 0 ? text.length : close + block[1].length;
      if (close < 0) incomplete = true;
      const raw = text.slice(i, end);
      line += countNewlines(raw);
      push("comment", raw, startLine);
      i = end;
      continue;
    }
    if (commentStartsAt(i)) {
      const newline = text.indexOf("\n", i);
      const end = newline < 0 ? text.length : newline;
      push("comment", text.slice(i, end).trimEnd(), startLine);
      i = end;
      continue;
    }

    const triple = spec.triple.find((opener) => text.startsWith(opener, i));
    const isEscaped = spec.quotes.includes(c);
    const isRaw = spec.rawQuotes.includes(c);
    if (triple !== undefined || isEscaped || isRaw) {
      const scanned =
        triple !== undefined
          ? scanQuoted(text, i, triple, true, true)
          : scanQuoted(text, i, c, isEscaped, isRaw || spec.multilineQuotes.includes(c));
      const raw = text.slice(i, scanned.end);
      if (!scanned.closed) incomplete = true;
      line += countNewlines(raw);
      push("string", raw, startLine);
      i = scanned.end;
      continue;
    }

    if (DIGIT.test(c)) {
      let j = i + 1;
      while (j < text.length && NUMBER_PART.test(text.charAt(j))) j++;
      push("number", text.slice(i, j), startLine);
      i = j;
      continue;
    }
    const dashIdent = spec.dashIdents && c === "-" && /[\p{L}\p{N}_-]/u.test(text.charAt(i + 1));
    if (IDENT_START.test(c) || dashIdent) {
      let j = i + 1;
      while (
        j < text.length &&
        (IDENT_PART.test(text.charAt(j)) || (spec.dashIdents && text.charAt(j) === "-"))
      ) {
        j++;
      }
      push("ident", text.slice(i, j), startLine);
      i = j;
      continue;
    }
    if (OPERATOR_CHARS.has(c)) {
      let j = i + 1;
      while (j < text.length && OPERATOR_CHARS.has(text.charAt(j)) && !commentStartsAt(j)) j++;
      push("punct", text.slice(i, j), startLine);
      i = j;
      continue;
    }
    push("punct", c, startLine);
    i++;
  }
  if (spec.whitespace !== "free" && lineHasToken) push("nl", "\n", line);
  return { tokens, incomplete };
}
