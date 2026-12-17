// Zips dist/ into github-focused-diff-<version>.zip (repository root, or OUT_DIR).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
// OUT_DIR (set by `make release/package`) chooses where the zip goes; the default is the repository root.
const outDir = process.env["OUT_DIR"] ? path.resolve(process.env["OUT_DIR"]) : root;
mkdirSync(outDir, { recursive: true });
const zipPath = path.join(outDir, `github-focused-diff-${version}.zip`);

// zip updates an existing archive, which would keep files deleted from dist/.
rmSync(zipPath, { force: true });
execFileSync("zip", ["-qr", zipPath, "."], { cwd: path.join(root, "dist"), stdio: "inherit" });
console.log(zipPath);
