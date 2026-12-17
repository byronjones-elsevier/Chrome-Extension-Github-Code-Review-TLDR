import { describe, expect, it } from "vitest";
import { classifyBlock } from "../../src/core/classify";
import { DEFAULT_FILTERS, type Filters } from "../../src/core/filters";
import type { Following } from "../../src/core/normalize";

function verdict(
  path: string,
  removed: string[],
  added: string[],
  following: Following = undefined,
  filters: Filters = DEFAULT_FILTERS,
): string {
  const result = classifyBlock({ path, removed, added, following }, filters);
  return result.material ? "material" : result.category;
}

interface Case {
  name: string;
  path: string;
  removed: string[];
  added: string[];
  expected: string;
  following?: Following;
}

const CASES: Case[] = [
  // formatting
  {
    name: "re-wrapped call",
    path: "a.ts",
    removed: ["foo(a, b, c)"],
    added: ["foo(", "  a,", "  b,", "  c", ")"],
    expected: "formatting",
  },
  {
    name: "indentation only (free whitespace)",
    path: "a.ts",
    removed: ["  return x;"],
    added: ["    return x;"],
    expected: "formatting",
  },
  { name: "blank line added", path: "a.ts", removed: [], added: [""], expected: "formatting" },
  {
    name: "blank lines removed",
    path: "a.go",
    removed: ["", ""],
    added: [],
    expected: "formatting",
  },
  {
    name: "CRLF versus LF",
    path: "a.ts",
    removed: ["const a = 1;\r", "const b = 2;\r"],
    added: ["const a = 1;", "const b = 2;"],
    expected: "formatting",
  },
  {
    name: "single to double quotes",
    path: "a.ts",
    removed: ["const s = 'a';"],
    added: ['const s = "a";'],
    expected: "formatting",
  },
  {
    name: "quote change with an escape is material",
    path: "a.ts",
    removed: ["const s = 'it\\'s';"],
    added: ['const s = "it\'s";'],
    expected: "material",
  },
  {
    name: "python quote style (black)",
    path: "a.py",
    removed: ["x = 'a'"],
    added: ['x = "a"'],
    expected: "formatting",
  },
  {
    name: "quote change in php is material (interpolation)",
    path: "a.php",
    removed: ["$a = 'x';"],
    added: ['$a = "x";'],
    expected: "material",
  },
  {
    name: "semicolon added at line end",
    path: "a.ts",
    removed: ["const a = 1"],
    added: ["const a = 1;"],
    expected: "formatting",
    following: "const b = 2;",
  },
  {
    name: "semicolon added before a line starting with a parenthesis (ASI hazard)",
    path: "a.ts",
    removed: ["const a = b"],
    added: ["const a = b;"],
    expected: "material",
    following: "(c || d).run();",
  },
  {
    name: "semicolon added when the following line is unknown",
    path: "a.ts",
    removed: ["const a = b"],
    added: ["const a = b;"],
    expected: "material",
    following: null,
  },
  {
    name: "semicolon removed after if condition changes the statement",
    path: "a.ts",
    removed: ["if (ready);"],
    added: ["if (ready)"],
    expected: "material",
    following: "run();",
  },
  {
    name: "mid-line semicolon in for header is kept",
    path: "a.ts",
    removed: ["for (;;) {}"],
    added: ["for (;) {}"],
    expected: "material",
  },
  {
    name: "semicolon in css between declarations is not optional",
    path: "a.css",
    removed: ["a { color: red; background: blue }"],
    added: ["a { color: red\n background: blue }"],
    expected: "material",
  },
  {
    name: "trailing comma added before a closing bracket on the next line",
    path: "a.ts",
    removed: ["  b"],
    added: ["  b,"],
    expected: "formatting",
    following: "]",
  },
  {
    name: "trailing comma with unknown follower is material",
    path: "a.ts",
    removed: ["  b"],
    added: ["  b,"],
    expected: "material",
    following: "c: 1,",
  },
  {
    name: "rust one-tuple comma is material",
    path: "a.rs",
    removed: ["let t = (1)"],
    added: ["let t = (1,)"],
    expected: "material",
    following: undefined,
  },
  {
    name: "array hole comma is material",
    path: "a.ts",
    removed: ["const a = []"],
    added: ["const a = [,]"],
    expected: "material",
  },
  // whitespace-significant languages (REQ-FILT-8)
  {
    name: "python re-indent is material",
    path: "a.py",
    removed: ["    return x"],
    added: ["        return x"],
    expected: "material",
  },
  {
    name: "python trailing whitespace is formatting",
    path: "a.py",
    removed: ["    return x   "],
    added: ["    return x"],
    expected: "formatting",
  },
  {
    name: "yaml re-indent is material",
    path: "a.yaml",
    removed: ["  key: value"],
    added: ["    key: value"],
    expected: "material",
  },
  {
    name: "markdown re-wrap is material",
    path: "a.md",
    removed: ["one two"],
    added: ["one", "two"],
    expected: "material",
  },
  {
    name: "unknown extension intra-line spacing is formatting",
    path: "notes.txt",
    removed: ["a   b"],
    added: ["a b"],
    expected: "formatting",
  },
  // semantics must stay visible
  {
    name: "== to ===",
    path: "a.ts",
    removed: ["if (a == b) {}"],
    added: ["if (a === b) {}"],
    expected: "material",
  },
  {
    name: "a--b versus a - -b",
    path: "a.ts",
    removed: ["x = a--b"],
    added: ["x = a - -b"],
    expected: "material",
  },
  {
    name: "whitespace inside a string",
    path: "a.ts",
    removed: ["const s = 'a b';"],
    added: ["const s = 'a  b';"],
    expected: "material",
  },
  {
    name: "unterminated string fails safe",
    path: "a.ts",
    removed: ["const s = 'a;"],
    added: ["const s = 'a ;"],
    expected: "material",
  },
  {
    name: "unterminated block comment fails safe",
    path: "a.ts",
    removed: ["/* a"],
    added: ["/*  a"],
    expected: "material",
  },
  // comments
  {
    name: "comment text edited",
    path: "a.ts",
    removed: ["// old note"],
    added: ["// new note"],
    expected: "comment",
  },
  {
    name: "comment added",
    path: "a.ts",
    removed: [],
    added: ["/** Explains it. */"],
    expected: "comment",
  },
  {
    name: "trailing comment edited",
    path: "a.py",
    removed: ["x = 1  # old"],
    added: ["x = 1  # new"],
    expected: "comment",
  },
  {
    name: "comment plus a code change is material",
    path: "a.ts",
    removed: ["// old", "run(1);"],
    added: ["// new", "run(2);"],
    expected: "material",
  },
  {
    name: "tool directive comment is material",
    path: "a.ts",
    removed: ["// eslint-disable-next-line no-console"],
    added: ["// eslint-disable-next-line no-alert"],
    expected: "material",
  },
  {
    name: "removed ts-ignore is material",
    path: "a.ts",
    removed: ["// @ts-ignore"],
    added: [],
    expected: "material",
  },
  {
    name: "shebang edit is material",
    path: "a.py",
    removed: ["#!/usr/bin/env python"],
    added: ["#!/usr/bin/env python3"],
    expected: "material",
  },
  {
    name: "regex containing slashes is not a comment",
    path: "a.ts",
    removed: ["const r = /a\\//; run(1);"],
    added: ["const r = /a\\//; run(2);"],
    expected: "material",
  },
  // import reorder
  {
    name: "js imports swapped",
    path: "a.ts",
    removed: ["import { a } from './a';", "import { b } from './b';"],
    added: ["import { b } from './b';", "import { a } from './a';"],
    expected: "import-reorder",
  },
  {
    name: "js named specifiers reordered",
    path: "a.ts",
    removed: ["import { b, a } from './m';"],
    added: ["import { a, b } from './m';"],
    expected: "import-reorder",
  },
  {
    name: "js import with a side-effect import added",
    path: "a.ts",
    removed: ["import { a } from './a';", "import { b } from './b';"],
    added: ["import { b } from './b';", "import './polyfill';", "import { a } from './a';"],
    expected: "material",
  },
  {
    name: "js import specifier added",
    path: "a.ts",
    removed: ["import { a } from './m';"],
    added: ["import { a, b } from './m';"],
    expected: "material",
  },
  {
    name: "js dynamic import is not an import statement",
    path: "a.ts",
    removed: ["import('./a');", "import('./b');"],
    added: ["import('./b');", "import('./a');"],
    expected: "material",
  },
  {
    name: "python imports sorted",
    path: "a.py",
    removed: ["import os", "import abc"],
    added: ["import abc", "import os"],
    expected: "import-reorder",
  },
  {
    name: "python parenthesized from-import reordered",
    path: "a.py",
    removed: ["from x import (", "    b,", "    a,", ")"],
    added: ["from x import a, b"],
    expected: "import-reorder",
  },
  {
    name: "python code mixed with imports",
    path: "a.py",
    removed: ["import os", "x = 1"],
    added: ["x = 1", "import os"],
    expected: "material",
  },
  {
    name: "go import group reordered",
    path: "a.go",
    removed: ['\t"os"', '\t"fmt"'],
    added: ['\t"fmt"', '\t"os"'],
    expected: "import-reorder",
  },
  {
    name: "java imports sorted",
    path: "A.java",
    removed: ["import b.B;", "import a.A;"],
    added: ["import a.A;", "import b.B;"],
    expected: "import-reorder",
  },
  {
    name: "rust use group reordered",
    path: "a.rs",
    removed: ["use std::{io, fmt};"],
    added: ["use std::{fmt, io};"],
    expected: "import-reorder",
  },
  {
    name: "csharp using var declarations are not imports",
    path: "a.cs",
    removed: ["using var a = Open();", "using var b = Open();"],
    added: ["using var b = Open();", "using var a = Open();"],
    expected: "material",
  },
  {
    name: "kotlin imports sorted",
    path: "a.kt",
    removed: ["import b.B", "import a.A"],
    added: ["import a.A", "import b.B"],
    expected: "import-reorder",
  },
  {
    name: "c includes reordered",
    path: "a.c",
    removed: ['#include "b.h"', "#include <a.h>"],
    added: ["#include <a.h>", '#include "b.h"'],
    expected: "import-reorder",
  },
  {
    name: "import reorder with a deleted comment is material",
    path: "a.ts",
    removed: ["// keep", "import { a } from './a';", "import { b } from './b';"],
    added: ["import { b } from './b';", "import { a } from './a';"],
    expected: "material",
  },
  // semantic edits that look small
  {
    name: "function body one token different",
    path: "a.ts",
    removed: ["function f() {", "  return 1;", "}"],
    added: ["function f() {", "  return 2;", "}"],
    expected: "material",
  },
];

describe("classifyBlock", () => {
  it.each(CASES)("$name", ({ path, removed, added, expected, following }) => {
    expect(verdict(path, removed, added, following)).toBe(expected);
  });

  it("is stable when line endings change", () => {
    for (const { path, removed, added, following } of CASES) {
      const crlf = (lines: string[]): string[] =>
        lines.map((line) => line.replace(/\r$/, "") + "\r");
      expect(verdict(path, crlf(removed), crlf(added), following)).toBe(
        verdict(
          path,
          removed.map((l) => l.replace(/\r$/, "")),
          added.map((l) => l.replace(/\r$/, "")),
          following,
        ),
      );
    }
  });

  it("skips a disabled filter as if it did not match (section 5.4)", () => {
    const off: Filters = { ...DEFAULT_FILTERS, formatting: false };
    expect(verdict("a.ts", ["  x;"], ["    x;"], undefined, off)).toBe("material");
    const noComments: Filters = { ...DEFAULT_FILTERS, comment: false };
    expect(verdict("a.ts", ["// a"], ["// b"], undefined, noComments)).toBe("material");
    const noImports: Filters = { ...DEFAULT_FILTERS, importReorder: false };
    expect(
      verdict("a.py", ["import b", "import a"], ["import a", "import b"], undefined, noImports),
    ).toBe("material");
  });

  it("gives the same answer for the same input", () => {
    const first = verdict("a.ts", ["a(1)"], ["a(\n1\n)"]);
    expect(verdict("a.ts", ["a(1)"], ["a(\n1\n)"])).toBe(first);
  });
});
