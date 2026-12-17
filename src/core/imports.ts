import type { ImportSpec } from "./languages";
import type { Token } from "./lexer";

const SEP = "\u0001";

function keyOf(token: Token): string {
  return token.type + ":" + token.value;
}

function isPunct(token: Token | undefined, value: string): boolean {
  return token?.type === "punct" && token.value === value;
}

/** Joins tokens, sorting the comma-separated members of the first `{ ... }` group. */
function canonical(tokens: readonly Token[]): string {
  const open = tokens.findIndex((token) => isPunct(token, "{"));
  if (open < 0) return tokens.map(keyOf).join(SEP);
  let depth = 0;
  let close = -1;
  for (let i = open; i < tokens.length; i++) {
    const token = tokens[i];
    if (isPunct(token, "{")) depth++;
    else if (isPunct(token, "}") && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) return tokens.map(keyOf).join(SEP);
  const items = splitTopLevel(tokens.slice(open + 1, close), ",").map((item) =>
    item.map(keyOf).join(SEP),
  );
  const members = items.filter((item) => item !== "").sort();
  return [
    ...tokens.slice(0, open + 1).map(keyOf),
    members.join(SEP + "," + SEP),
    ...tokens.slice(close).map(keyOf),
  ].join(SEP);
}

function splitTopLevel(tokens: readonly Token[], separator: string): Token[][] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.type === "punct" && (token.value === "{" || token.value === "(")) depth++;
    if (token.type === "punct" && (token.value === "}" || token.value === ")")) depth--;
    if (depth === 0 && isPunct(token, separator)) parts.push([]);
    else parts.at(-1)?.push(token);
  }
  return parts;
}

function jsStatements(tokens: readonly Token[]): string[] | null {
  const statements: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (isPunct(token, ";")) {
      i++;
      continue;
    }
    if (token?.type !== "ident" || token.value !== "import") return null;
    const next = tokens[i + 1];
    if (next === undefined || isPunct(next, "(") || isPunct(next, ".")) return null;
    let end = next.type === "string" ? i + 1 : -1;
    for (let j = i + 1; end < 0 && j < tokens.length; j++) {
      const current = tokens[j];
      if (isPunct(current, ";")) return null;
      if (
        current?.type === "ident" &&
        current.value === "from" &&
        tokens[j + 1]?.type === "string"
      ) {
        end = j + 1;
      }
    }
    if (end < 0) return null;
    statements.push(canonical(tokens.slice(i, end + 1)));
    i = end + 1;
  }
  return statements;
}

function pythonStatements(tokens: readonly Token[]): string[] | null {
  const lines: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (isPunct(token, "(")) depth++;
    if (isPunct(token, ")")) depth--;
    if (token.type === "nl" && depth <= 0) lines.push([]);
    else if (token.type !== "nl" && !(token.type === "indent" && depth > 0))
      lines.at(-1)?.push(token);
  }
  const statements: string[] = [];
  for (const line of lines) {
    if (line.length === 0) continue;
    const indent = line[0]?.type === "indent" ? (line[0]?.value ?? "0") : "0";
    const body = line.filter((token) => token.type !== "indent");
    const first = body[0];
    if (first?.type !== "ident" || (first.value !== "import" && first.value !== "from"))
      return null;
    const importAt = body.findIndex((token) => token.type === "ident" && token.value === "import");
    if (importAt < 0) return null;
    const names = body.slice(importAt + 1).filter((t) => !isPunct(t, "(") && !isPunct(t, ")"));
    if (names.some((token) => token.type === "punct" && !/^[,*.]+$/.test(token.value))) return null;
    if (body.slice(0, importAt).some((token) => token.type === "punct" && token.value !== ".")) {
      return null;
    }
    const sorted = splitTopLevel(names, ",")
      .map((item) => item.map(keyOf).join(SEP))
      .filter((item) => item !== "")
      .sort();
    statements.push(
      [indent, ...body.slice(0, importAt + 1).map(keyOf), sorted.join(SEP + "," + SEP)].join(SEP),
    );
  }
  return statements;
}

function groupByLine(tokens: readonly Token[]): Token[][] {
  const lines: Token[][] = [];
  let current = -1;
  for (const token of tokens) {
    if (token.line !== current) {
      lines.push([]);
      current = token.line;
    }
    lines.at(-1)?.push(token);
  }
  return lines;
}

function isGoSpec(line: readonly Token[]): boolean {
  const last = line.at(-1);
  if (last?.type !== "string") return false;
  if (line.length === 1) return true;
  const first = line[0];
  return line.length === 2 && (first?.type === "ident" || isPunct(first, "."));
}

function goStatements(tokens: readonly Token[]): string[] | null {
  const statements: string[] = [];
  let inGroup = false;
  for (const line of groupByLine(tokens)) {
    const first = line[0];
    if (inGroup && line.length === 1 && isPunct(first, ")")) {
      inGroup = false;
    } else if (!inGroup && first?.type === "ident" && first.value === "import") {
      const rest = line.slice(1);
      if (rest.length === 1 && isPunct(rest[0], "(")) inGroup = true;
      else if (isGoSpec(rest)) statements.push(["import", ...rest.map(keyOf)].join(SEP));
      else return null;
    } else if (isGoSpec(line)) {
      statements.push(["import", ...line.map(keyOf)].join(SEP));
    } else {
      return null;
    }
  }
  return statements;
}

const PATH_PUNCT = /^[.:*,{}=\\]+$/;

function semicolonStatements(tokens: readonly Token[], keywords: string[]): string[] | null {
  const statements: string[] = [];
  let current: Token[] = [];
  for (const token of tokens) {
    if (!isPunct(token, ";")) {
      current.push(token);
      continue;
    }
    const first = current[0];
    if (first?.type !== "ident" || !keywords.includes(first.value)) return null;
    const rest = current.slice(1);
    const invalid = rest.some(
      (item) =>
        (item.type === "punct" && !PATH_PUNCT.test(item.value)) ||
        item.type === "string" ||
        item.type === "number" ||
        (item.type === "ident" && (item.value === "var" || item.value === "new")),
    );
    if (invalid) return null;
    statements.push(canonical(current));
    current = [];
  }
  return current.length === 0 ? statements : null;
}

function lineStatements(tokens: readonly Token[], keywords: string[]): string[] | null {
  const statements: string[] = [];
  for (const line of groupByLine(tokens)) {
    const first = line[0];
    if (first?.type !== "ident" || !keywords.includes(first.value)) return null;
    const invalid = line
      .slice(1)
      .some(
        (item) => item.type !== "ident" && !(item.type === "punct" && /^[.*]+$/.test(item.value)),
      );
    if (invalid) return null;
    statements.push(line.map(keyOf).join(SEP));
  }
  return statements;
}

function cStatements(tokens: readonly Token[], keywords: string[]): string[] | null {
  const statements: string[] = [];
  for (const line of groupByLine(tokens)) {
    const [hash, word, ...rest] = line;
    if (!isPunct(hash, "#") || word?.type !== "ident" || !keywords.includes(word.value))
      return null;
    if (rest.length === 0) return null;
    statements.push(line.map(keyOf).join(SEP));
  }
  return statements;
}

/**
 * Splits comment-free, normalized tokens into canonical import statements, or
 * returns null when anything other than imports is present (section 5.3).
 */
export function importStatements(tokens: readonly Token[], spec: ImportSpec): string[] | null {
  const meaningful = tokens.filter((token) => token.type !== "comment");
  switch (spec.style) {
    case "js":
      return jsStatements(meaningful);
    case "python":
      return pythonStatements(meaningful);
    case "go":
      return goStatements(meaningful);
    case "semicolon":
      return semicolonStatements(meaningful, spec.keywords);
    case "line":
      return lineStatements(meaningful, spec.keywords);
    case "c":
      return cStatements(meaningful, spec.keywords);
  }
}
