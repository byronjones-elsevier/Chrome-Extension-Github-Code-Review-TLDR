import { chromium, expect, test, type BrowserContext } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startFakeGitHub, type FakeGitHub } from "./fake-github";

// Installs the release zip, not the test build, into a brand-new browser profile
// (M6 exit criterion). Run with `make test/package`, which sets GFD_PACKAGE_ZIP.
const zip = process.env["GFD_PACKAGE_ZIP"];
test.skip(zip === undefined, "set GFD_PACKAGE_ZIP to the release zip (make test/package)");

let fake: FakeGitHub;
let context: BrowserContext;
let unpacked = "";

test.beforeAll(async () => {
  if (zip === undefined) return;
  expect(existsSync(zip), `${zip} exists`).toBe(true);
  unpacked = mkdtempSync(path.join(tmpdir(), "gfd-unpacked-"));
  execFileSync("unzip", ["-q", zip, "-d", unpacked]);
  fake = await startFakeGitHub();
  context = await chromium.launchPersistentContext(
    mkdtempSync(path.join(tmpdir(), "gfd-fresh-profile-")),
    {
      channel: "chromium",
      args: [
        `--disable-extensions-except=${unpacked}`,
        `--load-extension=${unpacked}`,
        `--host-resolver-rules=MAP github.com 127.0.0.1:${fake.port}, MAP patch-diff.githubusercontent.com 127.0.0.1:${fake.port}`,
        "--ignore-certificate-errors",
        "--no-proxy-server",
      ],
    },
  );
});

test.afterAll(async () => {
  await context?.close();
  await fake?.close();
});

test("the zip holds a manifest that matches the package and asks for no more than it needs", () => {
  const manifest = JSON.parse(readFileSync(path.join(unpacked, "manifest.json"), "utf8")) as {
    version: string;
    minimum_chrome_version: string;
    permissions: string[];
    host_permissions: string[];
    optional_host_permissions: string[];
  };
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  expect(manifest.version).toBe(pkg.version);
  expect(manifest.minimum_chrome_version).toBe("120");
  // `scripting` registers the content script for an optional site once the user allows it (D-20); it shows no install warning.
  expect(manifest.permissions).toEqual(["storage", "scripting"]);
  // The test build adds local origins up front; the shipped build must not.
  expect(manifest.host_permissions).toEqual([
    "https://github.com/*",
    "https://patch-diff.githubusercontent.com/*",
  ]);
  expect(manifest.host_permissions.join()).not.toMatch(/127\.0\.0\.1|localhost|<all_urls>/);
  const files = readdirSync(unpacked, { recursive: true }).map(String);
  expect(files.filter((f) => f.endsWith(".map") || f.includes("test"))).toEqual([]);
});

test("loads on a fresh profile: the worker starts, settings open, and the button appears", async () => {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const base = /^chrome-extension:\/\/[^/]+/.exec(worker.url())?.[0] ?? "";
  expect(base).not.toBe("");

  const options = await context.newPage();
  await options.goto(`${base}/options.html`);
  await expect(options.getByRole("heading", { name: "AI providers" })).toBeVisible();
  await expect(options.getByText(/No provider yet\./)).toBeVisible();

  await context.addCookies([
    { name: "user_session", value: "1", domain: "github.com", path: "/", secure: true },
  ]);
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  // The shipped build closes the shadow root, so only the host element is visible to the page.
  await expect(page.locator("#gfd-host")).toBeAttached();
});
