import AxeBuilder from "@axe-core/playwright";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startFakeGitHub, type FakeGitHub } from "./fake-github";

const extension = path.resolve("dist-e2e");
const FILES_URL = "https://github.com/octo/repo/pull/8/files";

let fake: FakeGitHub;
let context: BrowserContext;

async function signIn(): Promise<void> {
  // Lax, like GitHub's own session cookie, so this also shows whether the
  // service worker's request carries such cookies (ENGINEERING.md D-1).
  await context.addCookies([
    {
      name: "user_session",
      value: "1",
      domain: "github.com",
      path: "/",
      secure: true,
      sameSite: "Lax",
    },
    {
      name: "_gitlab_session",
      value: "1",
      domain: "gitlab.com",
      path: "/",
      secure: true,
      sameSite: "Lax",
    },
  ]);
}

test.beforeAll(async () => {
  fake = await startFakeGitHub();
  context = await chromium.launchPersistentContext(
    mkdtempSync(path.join(tmpdir(), "gfd-profile-")),
    {
      channel: "chromium",
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        `--host-resolver-rules=MAP github.com 127.0.0.1:${fake.port}, MAP gitlab.com 127.0.0.1:${fake.port}, MAP patch-diff.githubusercontent.com 127.0.0.1:${fake.port}`,
        "--ignore-certificate-errors",
        // A system or corporate proxy would bypass the host mapping above.
        "--no-proxy-server",
      ],
    },
  );
  if (context.serviceWorkers().length === 0) await context.waitForEvent("serviceworker");
});

test.afterAll(async () => {
  await context.close();
  await fake.close();
});

test.beforeEach(async () => {
  await context.clearCookies();
  await signIn();
});

async function open(page: Page, url = FILES_URL): Promise<void> {
  await page.goto(url);
  await page.getByRole("button", { name: /TL;DR/ }).click();
}

test("shows the focused diff for a signed-in user (REQ-PAGE-4, REQ-DIFF-*)", async () => {
  const page = await context.newPage();
  await open(page);
  const dialog = page.getByRole("dialog", { name: "GitHub Focused Diff" });
  await expect(dialog.locator(".summary")).toHaveText(
    "Showing 3 of 4 changed blocks in 2 files. Hidden: 1 import reorder, 1 renamed.",
  );
  await expect(dialog.locator("details.section")).toHaveCount(3);
  await expect(dialog.locator(".listings")).toContainText(
    "Renamed: docs/old-name.md -> docs/new-name.md",
  );
  await expect(dialog.locator(".listings")).toContainText("logo.png: Binary file");
  const added = dialog.locator("tr.add").filter({ hasText: "SHIPPING" });
  await expect(added).toHaveCount(1);
  await expect(added.locator(".sr-only")).toHaveText("Added: ");
  const link = dialog.locator("a.ghlink").first();
  await expect(link).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\/octo\/repo\/pull\/8\/files#diff-[0-9a-f]{64}R3$/,
  );
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("hides immaterial blocks behind a toggle (REQ-DIFF-6, REQ-FILT-7)", async () => {
  const page = await context.newPage();
  await open(page);
  const dialog = page.getByRole("dialog", { name: "GitHub Focused Diff" });
  await expect(dialog.locator("tr.placeholder")).toHaveText(
    "Hidden import reorder: 2 removed, 2 added",
  );
  await expect(dialog.locator("tr.add").filter({ hasText: "import { Tax }" })).toHaveCount(0);

  const toggle = dialog.getByRole("button", { name: "Show hidden changes" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  const pressed = dialog.getByRole("button", { name: "Hide hidden changes" });
  await expect(pressed).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator("tr.hiddenlabel")).toHaveText("Import reorder (2 removed, 2 added)");
  await expect(dialog.locator("tr.add").filter({ hasText: "import { Tax }" })).toHaveCount(1);
  await expect(dialog.locator('[role="status"]')).toHaveText(
    "Showing all 4 changed blocks, hidden ones labeled.",
  );
  const results = await new AxeBuilder({ page }).include("#gfd-host").analyze();
  expect(results.violations).toEqual([]);

  await pressed.click();
  await expect(dialog.locator("tr.placeholder")).toHaveCount(1);
});

test("tells a signed-out user how to fix it and allows retry (REQ-PAGE-5)", async () => {
  await context.clearCookies();
  const page = await context.newPage();
  await open(page);
  await expect(page.getByRole("alert")).toHaveText(
    "Could not load this pull request's diff. Sign in to GitHub and check you have access, then try again.",
  );
  await signIn();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".summary")).toBeVisible();
});

test("is keyboard operable and returns focus (REQ-A11Y-1)", async () => {
  const page = await context.newPage();
  await page.goto(FILES_URL);
  const button = page.getByRole("button", { name: /TL;DR/ });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".summary")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(button).toBeFocused();
});

test("expand all and collapse all control every section", async () => {
  const page = await context.newPage();
  await open(page);
  const sections = page.locator("details.section");
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(page.locator("details.section[open]")).toHaveCount(0);
  await page.getByRole("button", { name: "Expand all" }).click();
  await expect(page.locator("details.section[open]")).toHaveCount(await sections.count());
});

test("has no accessibility violations in the dialog (REQ-A11Y-*)", async () => {
  const page = await context.newPage();
  await open(page);
  await expect(page.locator(".summary")).toBeVisible();
  const results = await new AxeBuilder({ page }).include("#gfd-host").analyze();
  expect(results.violations).toEqual([]);
});

test("keeps exactly one button across Turbo navigation (REQ-PAGE-3, REQ-PAGE-6)", async () => {
  const page = await context.newPage();
  await page.goto(FILES_URL);
  const host = page.locator("#gfd-host");
  await expect(host).toHaveCount(1);
  const navigate = (url: string): Promise<void> =>
    page.evaluate((target) => {
      history.pushState({}, "", target);
      document.dispatchEvent(new Event("turbo:load"));
    }, url);
  await navigate("/octo/repo/pull/8/commits/abc1234");
  await expect(host).toHaveCount(0);
  await navigate("/octo/repo/pull/8");
  await expect(host).toHaveCount(1);
  await navigate("/octo/repo/pull/9/files");
  await expect(host).toHaveCount(1);
  await navigate("/octo/repo/pull/9/files");
  await expect(host).toHaveCount(1);
});

test("falls back to a fixed button when no anchor exists (REQ-PAGE-2)", async () => {
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/9");
  await expect(page.locator("#gfd-host.fixed")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /TL;DR/ })).toBeVisible();
});

test("does not act on commit views the manifest also matches (REQ-PAGE-1)", async () => {
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/commits/abc1234");
  await expect(page.locator("#gfd-host")).toHaveCount(0);
});

test("a page-context fetch of the diff fails, which is why the worker fetches it (REQ-PAGE-4)", async () => {
  // The redirect target sends no CORS headers, so a content script (bound by
  // the same rules as the page) could not read it.
  const page = await context.newPage();
  await page.goto(FILES_URL);
  const outcome = await page.evaluate(async () => {
    try {
      await fetch("/octo/repo/pull/8.diff", { credentials: "include" });
      return "readable";
    } catch {
      return "blocked";
    }
  });
  expect(outcome).toBe("blocked");
});

test("uses the fixed button when the only anchor is hidden (REQ-PAGE-2)", async () => {
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/10");
  await expect(page.locator("#gfd-host.fixed")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /TL;DR/ })).toBeVisible();
});

test("restores the button when the page re-renders its header (REQ-PAGE-3)", async () => {
  const page = await context.newPage();
  await page.goto(FILES_URL);
  await expect(page.locator(".pr-review-tools > #gfd-host")).toHaveCount(1);
  // Replace the header the way a client-side re-render would, with no Turbo event.
  await page.evaluate(() => {
    document.querySelector(".pr-review-tools")?.remove();
    setTimeout(() => {
      const replacement = document.createElement("div");
      replacement.className = "pr-review-tools";
      document.querySelector("main")?.append(replacement);
    }, 150);
  });
  await expect(page.locator(".pr-review-tools > #gfd-host")).toHaveCount(1);
  await expect(page.locator("#gfd-host")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /TL;DR/ })).toBeVisible();
});

test("mounts on the /changes view of a pull request (REQ-PAGE-1)", async () => {
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/changes");
  await expect(page.locator("#gfd-host")).toHaveCount(1);
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".summary")).toBeVisible();
});

test("sits beside the diff settings gear in GitHub's new experience (REQ-PAGE-2)", async () => {
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/11/changes");
  const host = page.locator(".toolbar > #gfd-host");
  await expect(host).toHaveCount(1);
  await expect(page.locator("#gfd-host.fixed")).toHaveCount(0);
  // The button comes just before the gear's container, so it is not inside it.
  await expect(page.locator(".toolbar > #gfd-host + .container-show-on-sm__AbC123")).toHaveCount(1);
  // It is placed after another control, so it keeps a gap to it.
  await expect(host).toHaveCSS("margin-left", "8px");
  await expect(page.getByRole("button", { name: /TL;DR/ })).toBeVisible();
});

test("sits first in the actions row of the new Conversation header (REQ-PAGE-2)", async () => {
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/13");
  const row = page.locator('[data-component="PH_Actions"]');
  await expect(row.locator("> #gfd-host")).toHaveCount(1);
  await expect(page.locator("#gfd-host.fixed")).toHaveCount(0);
  // The button comes before the Preview menu, in the same row.
  await expect(row.locator("> #gfd-host + .Launcher__vqrsva")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /TL;DR/ })).toBeVisible();
});

test("keeps the dialog header and close button fixed while the content scrolls (REQ-UI-2)", async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page);
  await expect(page.locator(".summary")).toBeVisible();
  const header = page.locator(".gfd-dialog .head");
  const before = await header.boundingBox();

  await page.mouse.move(640, 300);
  await page.mouse.wheel(0, 4000);
  // Wait until something in the dialog has actually scrolled.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.getElementById("gfd-host")?.shadowRoot;
        const body = root?.querySelector(".body");
        const dialog = root?.querySelector("dialog");
        return (body?.scrollTop ?? 0) + (dialog?.scrollTop ?? 0);
      }),
    )
    .toBeGreaterThan(0);

  // Keep scrolling past the end of the content, where the scroll passes to the dialog if it can scroll.
  await page.mouse.wheel(0, 4000);
  await page.mouse.wheel(0, 4000);
  const dialogOverflow = await page.evaluate(() => {
    const dialog = document.getElementById("gfd-host")?.shadowRoot?.querySelector("dialog");
    return dialog ? [dialog.scrollTop, dialog.scrollHeight - dialog.clientHeight] : null;
  });
  // Hidden screen-reader text must not give the dialog its own scroll range.
  expect(dialogOverflow).toEqual([0, 0]);

  const after = await header.boundingBox();
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(1);
  await expect(page.getByRole("button", { name: "Close" })).toBeInViewport();
});

test("works on a GitLab merge request, including nested groups (D-20)", async () => {
  const page = await context.newPage();
  await page.goto("https://gitlab.com/octo/repo/-/merge_requests/8/diffs");
  // The dynamic registration for an allowed optional site runs at startup; give it a moment.
  const button = page.getByRole("button", { name: /TL;DR/ });
  await expect(button).toBeVisible({ timeout: 15_000 });
  // The button carries the extension icon, drawn inline and hidden from screen readers.
  const icon = button.locator("svg.open-icon");
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute("aria-hidden", "true");
  await expect(button).toContainText("TL;DR");
  // The button sits first in GitLab's header actions row, with a gap on both sides.
  await expect(page.locator("#gfd-host")).toHaveCSS("margin-left", "8px");
  await expect(page.locator("#gfd-host")).toHaveCSS("margin-right", "8px");
  await expect(page.locator(".detail-page-header-actions #gfd-host")).toHaveCount(1);
  await button.click();
  const dialog = page.getByRole("dialog", { name: "GitHub Focused Diff" });
  await expect(dialog.locator(".subtitle")).toContainText("octo/repo #8: Fix pricing");
  await expect(dialog.locator("details.section")).toHaveCount(3);
  // A GitLab file link uses the SHA-1 of the path, on GitLab's own address.
  await expect(dialog.locator("a.ghlink").first()).toHaveAttribute(
    "href",
    /^https:\/\/gitlab\.com\/octo\/repo\/-\/merge_requests\/8\/diffs#[0-9a-f]{40}$/,
  );

  const nested = await context.newPage();
  await nested.goto("https://gitlab.com/group/sub/project/-/merge_requests/3");
  // This page has no header actions row (like the real one), so the button sits in the reaction row.
  await expect(nested.locator(".js-noteable-awards .awards #gfd-host")).toHaveCount(1);
  await nested.getByRole("button", { name: /TL;DR/ }).click();
  const second = nested.getByRole("dialog", { name: "GitHub Focused Diff" });
  await expect(second.locator(".subtitle")).toContainText("group/sub/project #3");
  await expect(second.locator("details.section")).toHaveCount(3);

  // On the changes tab, the button leads the toolbar that holds expand, collapse and preferences.
  const diffs = await context.newPage();
  await diffs.goto("https://gitlab.com/group/sub/project/-/merge_requests/3/diffs");
  await expect(diffs.locator(".gl-ml-auto #gfd-host")).toHaveCount(1);
  await expect(diffs.getByRole("button", { name: /TL;DR/ })).toBeVisible();
});

test("tells a signed-out GitLab visitor how to fix it (D-20)", async () => {
  await context.clearCookies();
  const page = await context.newPage();
  await open(page, "https://gitlab.com/octo/repo/-/merge_requests/8/diffs");
  const dialog = page.getByRole("dialog", { name: "GitHub Focused Diff" });
  await expect(dialog).toContainText("Sign in to GitLab and check you have access");
});
