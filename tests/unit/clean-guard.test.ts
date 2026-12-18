import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const guard = (...paths: string[]): ReturnType<typeof spawnSync> =>
  spawnSync("bash", ["scripts/safe-path.sh", ...paths], { encoding: "utf8" });

describe("scripts/safe-path.sh", () => {
  it.each([
    "",
    ".",
    "..",
    "/",
    "/etc",
    "~",
    "~/work",
    "../outside",
    "a/../b",
    "a/..",
    "a b",
    "dist*",
    "src",
    "tests/unit/admin.test.ts",
  ])("refuses %j", (path) => {
    const result = guard(path);
    expect(result.status).toBe(1);
    expect(String(result.stderr)).toContain("refusing to remove");
  });

  it("refuses when any one path in the list is unsafe", () => {
    expect(guard("dist", "/").status).toBe(1);
  });

  it("refuses an empty list", () => {
    expect(guard().status).toBe(1);
  });

  it("accepts build outputs, caches, and paths that do not exist", () => {
    expect(guard("dist", "dist-e2e", "artifacts/sbom", "node_modules", "no-such-dir").status).toBe(
      0,
    );
  });
});

describe("cleanup targets (dry run: nothing is removed)", () => {
  const dryRun = (...args: string[]): string =>
    execFileSync("make", ["-n", ...args], { encoding: "utf8" });

  it("checks every path before it removes anything, and names what it removes", () => {
    for (const target of ["clean", "distclean"]) {
      const text = dryRun(target);
      expect(text.indexOf("scripts/safe-path.sh")).toBeGreaterThan(-1);
      expect(text.indexOf("scripts/safe-path.sh")).toBeLessThan(text.indexOf("rm -rf --"));
    }
    expect(dryRun("clean")).toContain("dist dist-e2e artifacts artifacts/sbom");
    expect(dryRun("distclean")).toContain("node_modules");
  });

  it("makes purge require CONFIRM=yes before it touches anything", () => {
    const text = dryRun("purge");
    expect(text).toContain('test "" = "yes"');
    expect(text.indexOf('test "" = "yes"')).toBeLessThan(text.indexOf("playwright uninstall"));
    expect(dryRun("purge", "CONFIRM=yes")).toContain('test "yes" = "yes"');
  });

  it("lists the targets in help", () => {
    const text = execFileSync("make", ["help"], { encoding: "utf8" });
    for (const name of ["clean", "distclean", "purge"]) expect(text).toContain(name);
  });
});
