// Builds the extension into dist/: background worker (ES module), content
// script (classic IIFE, as content scripts cannot be modules), options page,
// icons, and the manifest. Pass --watch to rebuild on change.
import { build } from "vite";
import { copyFile, cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "dist");
const watch = process.argv.includes("--watch") ? {} : null;

function buildScript(name, entry, format) {
  return build({
    configFile: false,
    root,
    logLevel: "warn",
    build: {
      outDir: dist,
      emptyOutDir: false,
      minify: false,
      watch,
      lib: {
        entry: path.join(root, entry),
        formats: [format],
        name,
        fileName: () => `${name}.js`,
      },
    },
  });
}

function buildOptionsPage() {
  return build({
    configFile: false,
    root: path.join(root, "src/options"),
    base: "./",
    logLevel: "warn",
    build: {
      outDir: dist,
      emptyOutDir: false,
      minify: false,
      watch,
      modulePreload: { polyfill: false },
      rollupOptions: { input: path.join(root, "src/options/options.html") },
    },
  });
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await copyFile(path.join(root, "src/manifest.json"), path.join(dist, "manifest.json"));
await cp(path.join(root, "src/icons"), path.join(dist, "icons"), { recursive: true });
await Promise.all([
  buildScript("background", "src/background/service-worker.ts", "es"),
  buildScript("content", "src/content/index.ts", "iife"),
  buildOptionsPage(),
]);
