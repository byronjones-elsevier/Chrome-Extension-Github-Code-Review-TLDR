// Builds the extension into dist/: background worker (ES module), content
// script (classic IIFE, as content scripts cannot be modules), options page,
// icons, and the manifest. Pass --watch to rebuild on change, or --e2e for the
// test build (dist-e2e/, open shadow roots).
import { build } from "vite";
import { watch as watchPath } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const e2e = process.argv.includes("--e2e");
const dist = path.join(root, e2e ? "dist-e2e" : "dist");
// Only the e2e build opens shadow roots, so Playwright can query the dialog.
const define = { __GFD_SHADOW_MODE__: JSON.stringify(e2e ? "open" : "closed") };
const watch = process.argv.includes("--watch") ? {} : null;

function buildScript(name, entry, format) {
  return build({
    configFile: false,
    root,
    logLevel: "warn",
    define,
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
// The manifest and icons are not part of any bundled entry's dependency graph,
// so they are copied here and, in watch mode, copied again when they change.
async function copyStatic() {
  const manifest = JSON.parse(await readFile(path.join(root, "src/manifest.json"), "utf8"));
  if (e2e) {
    // Playwright cannot click Chrome's permission prompt, so the test build
    // grants the local fake provider's origins up front. The shipped manifest
    // keeps them optional.
    manifest.host_permissions.push(
      "http://127.0.0.1/*",
      "http://localhost/*",
      "https://gitlab.com/*",
    );
  }
  await writeFile(path.join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await cp(path.join(root, "src/icons"), path.join(dist, "icons"), { recursive: true });
}

await copyStatic();
if (watch !== null) {
  let timer;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      copyStatic().catch((error) => console.error("Copying static files failed:", error));
    }, 100);
  };
  // Watch the directory, not the file: editors save by replacing the file,
  // which would leave a file-level watcher attached to the old inode.
  watchPath(path.join(root, "src"), (_event, filename) => {
    if (filename === "manifest.json") schedule();
  });
  watchPath(path.join(root, "src/icons"), { recursive: true }, schedule);
}
await Promise.all([
  buildScript("background", "src/background/service-worker.ts", "es"),
  buildScript("content", "src/content/index.ts", "iife"),
  buildOptionsPage(),
]);
