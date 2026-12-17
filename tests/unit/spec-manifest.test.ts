import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Spec-drift test (ENGINEERING.md 11.3): the manifest block in section 3.4 must
// equal src/manifest.json, and the manifest version must equal package.json.
function specManifest(): unknown {
  const spec = readFileSync("ENGINEERING.md", "utf8");
  const section = spec.slice(spec.indexOf("### 3.4 Manifest"));
  const match = /```json\n([\s\S]*?)\n```/.exec(section);
  if (match?.[1] === undefined) {
    throw new Error("Manifest block not found in ENGINEERING.md section 3.4");
  }
  return JSON.parse(match[1]);
}

describe("manifest", () => {
  it("matches the block in ENGINEERING.md", () => {
    const actual: unknown = JSON.parse(readFileSync("src/manifest.json", "utf8"));
    expect(actual).toEqual(specManifest());
  });

  it("has the same version as package.json", () => {
    const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8")) as { version: string };
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    expect(manifest.version).toBe(pkg.version);
  });
});
