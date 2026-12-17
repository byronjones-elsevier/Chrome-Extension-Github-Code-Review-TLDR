import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

const sources = files("src").filter((file) => /\.(ts|html)$/.test(file));
const read = (file: string): string => readFileSync(file, "utf8");

describe("static hardening (REQ-SEC-7, REQ-AI-3, REQ-A11Y-6)", () => {
  it.each([
    ["innerHTML", /\.(?:innerHTML|outerHTML)\s*=/],
    ["insertAdjacentHTML", /insertAdjacentHTML\s*\(/],
    ["document.write", /document\.write\s*\(/],
    ["eval", /\beval\s*\(/],
    ["Function constructor", /new\s+Function\s*\(/],
    ["string timer", /set(?:Timeout|Interval)\s*\(\s*["'`]/],
    ["remote script", /<script[^>]+src=["']https?:/],
    ["inline script", /<script(?![^>]*\bsrc=)[^>]*>\s*\S/],
    ["inline handler", /\son(?:click|load|error)\s*=/],
  ])("has no %s", (_name, pattern) => {
    const hits = sources.filter((file) => pattern.test(read(file)));
    expect(hits).toEqual([]);
  });

  it("never logs outside the allow-listed helper", () => {
    const hits = sources.filter(
      (file) =>
        file !== path.join("src", "shared", "log.ts") && /\bconsole\.\w+\s*\(/.test(read(file)),
    );
    expect(hits).toEqual([]);
  });

  it("uses no animation, or honors reduced motion", () => {
    for (const file of files("src").filter((f) => f.endsWith(".css"))) {
      const css = read(file);
      if (/\banimation\b|\btransition\b/.test(css)) {
        expect(css, file).toContain("prefers-reduced-motion");
      }
    }
  });
});
