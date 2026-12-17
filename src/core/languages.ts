export type WhitespaceMode = "free" | "indent" | "newline";
/** `eol`: a `;` may go at a line end or before `}`. `close`: only before `}`. */
export type SemiMode = "eol" | "close" | "none";
/** `no-paren`: a trailing comma is optional before `]` and `}` but not `)` (Rust tuples). */
export type CommaMode = "all" | "no-paren" | "none";

export type ImportStyle = "js" | "python" | "go" | "semicolon" | "line" | "c";

export interface ImportSpec {
  style: ImportStyle;
  keywords: string[];
}

export interface LanguageSpec {
  id: string;
  whitespace: WhitespaceMode;
  lineComments: string[];
  blockComments: [string, string][];
  /** Quote characters whose strings honor backslash escapes. */
  quotes: string;
  /** Quote characters whose strings have no escapes and may span lines. */
  rawQuotes: string;
  /** Escape-aware quote characters whose strings may span lines. */
  multilineQuotes: string;
  triple: string[];
  /** Identifiers may contain `-` (CSS family). */
  dashIdents: boolean;
  quoteEquiv: boolean;
  optionalSemi: SemiMode;
  trailingComma: CommaMode;
  imports: ImportSpec | null;
}

const BASE: LanguageSpec = {
  id: "unknown",
  whitespace: "newline",
  lineComments: [],
  blockComments: [],
  quotes: "",
  rawQuotes: "",
  multilineQuotes: "",
  triple: [],
  dashIdents: false,
  quoteEquiv: false,
  optionalSemi: "none",
  trailingComma: "none",
  imports: null,
};

const CLIKE: Partial<LanguageSpec> = {
  whitespace: "free",
  lineComments: ["//"],
  blockComments: [["/*", "*/"]],
  quotes: "\"'",
};

function define(id: string, overrides: Partial<LanguageSpec>): LanguageSpec {
  return { ...BASE, ...overrides, id };
}

const JS_IMPORTS: ImportSpec = { style: "js", keywords: ["import"] };

const JS_LIKE = define("js", {
  ...CLIKE,
  quotes: "\"'`",
  multilineQuotes: "`",
  quoteEquiv: true,
  optionalSemi: "eol",
  trailingComma: "all",
  imports: JS_IMPORTS,
});

const CSS = define("css", {
  whitespace: "free",
  blockComments: [["/*", "*/"]],
  quotes: "\"'",
  dashIdents: true,
  quoteEquiv: true,
  optionalSemi: "close",
});

const SCSS = define("scss", {
  ...CSS,
  lineComments: ["//"],
  trailingComma: "all",
});

const LESS = define("less", { ...CSS, lineComments: ["//"] });

const JAVA = define("java", {
  ...CLIKE,
  triple: ['"""'],
  trailingComma: "all",
  imports: { style: "semicolon", keywords: ["import"] },
});

const KOTLIN = define("kotlin", {
  ...CLIKE,
  triple: ['"""'],
  optionalSemi: "eol",
  trailingComma: "all",
  imports: { style: "line", keywords: ["import"] },
});

const SWIFT = define("swift", {
  ...CLIKE,
  triple: ['"""'],
  optionalSemi: "eol",
  trailingComma: "all",
  imports: { style: "line", keywords: ["import"] },
});

const C_LIKE = define("c", {
  ...CLIKE,
  imports: { style: "c", keywords: ["include", "import"] },
});

const PYTHON = define("python", {
  whitespace: "indent",
  lineComments: ["#"],
  quotes: "\"'",
  triple: ['"""', "'''"],
  quoteEquiv: true,
  imports: { style: "python", keywords: ["import", "from"] },
});

const YAML = define("yaml", {
  whitespace: "indent",
  lineComments: ["#"],
  quotes: '"',
  rawQuotes: "'",
  multilineQuotes: '"',
});

const MAKE = define("make", { whitespace: "indent", lineComments: ["#"] });

const GO = define("go", {
  ...CLIKE,
  rawQuotes: "`",
  trailingComma: "all",
  imports: { style: "go", keywords: ["import"] },
});

const RUST = define("rust", {
  whitespace: "free",
  lineComments: ["//"],
  blockComments: [["/*", "*/"]],
  quotes: '"',
  multilineQuotes: '"',
  trailingComma: "no-paren",
  imports: { style: "semicolon", keywords: ["use"] },
});

const CSHARP = define("csharp", {
  ...CLIKE,
  trailingComma: "all",
  imports: { style: "semicolon", keywords: ["using"] },
});

const PHP = define("php", {
  ...CLIKE,
  multilineQuotes: "\"'",
  trailingComma: "all",
  imports: { style: "semicolon", keywords: ["use"] },
});

const JSONC = define("jsonc", {
  ...CLIKE,
  quotes: '"',
  quoteEquiv: true,
  trailingComma: "all",
});

const JSON_PLAIN = define("json", { whitespace: "free", quotes: '"' });

const HTML = define("html", { blockComments: [["<!--", "-->"]] });

const UNKNOWN = define("unknown", {});

const BY_EXTENSION: Record<string, LanguageSpec> = {
  ts: JS_LIKE,
  tsx: JS_LIKE,
  mts: JS_LIKE,
  cts: JS_LIKE,
  js: JS_LIKE,
  jsx: JS_LIKE,
  mjs: JS_LIKE,
  cjs: JS_LIKE,
  json: JSON_PLAIN,
  jsonc: JSONC,
  css: CSS,
  scss: SCSS,
  less: LESS,
  py: PYTHON,
  yaml: YAML,
  yml: YAML,
  mk: MAKE,
  go: GO,
  java: JAVA,
  kt: KOTLIN,
  kts: KOTLIN,
  swift: SWIFT,
  c: C_LIKE,
  cc: C_LIKE,
  cpp: C_LIKE,
  cxx: C_LIKE,
  h: C_LIKE,
  hh: C_LIKE,
  hpp: C_LIKE,
  cs: CSHARP,
  rs: RUST,
  php: PHP,
  html: HTML,
  htm: HTML,
  xml: HTML,
  svg: HTML,
};

const BY_BASENAME: Record<string, LanguageSpec> = {
  makefile: MAKE,
  gnumakefile: MAKE,
};

/** Picks the lexer rules for a file path; unknown files get whitespace-only rules. */
export function languageFor(path: string): LanguageSpec {
  const base = (path.split("/").at(-1) ?? path).toLowerCase();
  const byName = BY_BASENAME[base];
  if (byName !== undefined) return byName;
  const dot = base.lastIndexOf(".");
  if (dot < 0) return UNKNOWN;
  return BY_EXTENSION[base.slice(dot + 1)] ?? UNKNOWN;
}
