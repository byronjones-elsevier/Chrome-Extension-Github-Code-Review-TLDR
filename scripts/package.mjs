// Zips dist/ into github-focused-diff-<version>.zip at the repository root.
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const zipPath = path.join(root, `github-focused-diff-${version}.zip`);

// zip updates an existing archive, which would keep files deleted from dist/.
rmSync(zipPath, { force: true });
execFileSync("zip", ["-qr", zipPath, "."], { cwd: path.join(root, "dist"), stdio: "inherit" });
console.log(zipPath);
