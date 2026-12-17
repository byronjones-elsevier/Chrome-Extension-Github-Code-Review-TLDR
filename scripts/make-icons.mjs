// Renders assets/icon.svg to the PNG sizes Chrome requires in src/icons/.
// Requires `rsvg-convert` (librsvg, for example `brew install librsvg`).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, "src/icons");
mkdirSync(outDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  execFileSync("rsvg-convert", [
    "--width",
    String(size),
    "--height",
    String(size),
    "--output",
    path.join(outDir, `icon-${size}.png`),
    path.join(root, "assets/icon.svg"),
  ]);
}
