import AxeBuilder from "@axe-core/playwright";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startFakeGitHub, type FakeGitHub } from "./fake-github";
import { startFakeProvider, type FakeProvider } from "./fake-provider";

const extension = path.resolve("dist-e2e");
const KEY = "sk-test-key-123456";

let github: FakeGitHub;
let provider: FakeProvider;
let context: BrowserContext;
let optionsUrl: string;

test.beforeAll(async () => {
  github = await startFakeGitHub();
  provider = await startFakeProvider();
  context = await chromium.launchPersistentContext(
    mkdtempSync(path.join(tmpdir(), "gfd-profile-")),
    {
      channel: "chromium",
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        `--host-resolver-rules=MAP github.com 127.0.0.1:${github.port}, MAP gitlab.com 127.0.0.1:${github.port}, MAP patch-diff.githubusercontent.com 127.0.0.1:${github.port}`,
        "--ignore-certificate-errors",
        "--no-proxy-server",
      ],
    },
  );
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  optionsUrl = `${/^chrome-extension:\/\/[^/]+/.exec(worker.url())?.[0] ?? ""}/options.html`;
});

test.afterAll(async () => {
  await context.close();
  await provider.close();
  await github.close();
});

test.beforeEach(async () => {
  provider.requests.length = 0;
  provider.acceptKey = undefined;
  provider.delayMs = 0;
  const worker = context.serviceWorkers()[0];
  await worker?.evaluate(() => chrome.storage.local.clear());
  await worker?.evaluate(() => chrome.storage.session.clear());
  await worker?.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("focused-diff-cache", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("explanations");
        open.onsuccess = () => {
          const tx = open.result.transaction("explanations", "readwrite");
          tx.objectStore("explanations").clear();
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
});

async function openOptions(): Promise<Page> {
  const page = await context.newPage();
  await page.goto(optionsUrl);
  await expect(page.getByRole("heading", { name: "AI providers" })).toBeVisible();
  return page;
}

async function addProvider(
  page: Page,
  options: { name?: string; kind?: string; url?: string; key?: string; remember?: boolean } = {},
): Promise<void> {
  await page.getByRole("button", { name: "Add provider" }).click();
  await page.getByLabel("Name", { exact: true }).fill(options.name ?? "Local Claude");
  if (options.kind !== undefined) await page.getByLabel("Provider type").selectOption(options.kind);
  await page.getByLabel("Base URL").fill(options.url ?? `http://127.0.0.1:${provider.port}`);
  await page.getByLabel("Model").fill("test-model");
  if (options.key !== undefined)
    await page.getByLabel("API key", { exact: true }).fill(options.key);
  if (options.remember === false)
    await page.getByLabel("Remember API key on this device").uncheck();
  await page.getByRole("button", { name: "Save provider" }).click();
  // The page redraws when the save finishes; editing before then would be discarded.
  await expect(page.locator("#status")).toContainText(`Saved ${options.name ?? "Local Claude"}.`);
}

test("adds a provider, stores the key out of sight, and tests the connection (REQ-PROV-*, REQ-SEC-4)", async () => {
  const page = await openOptions();
  await addProvider(page, { key: KEY });
  const item = page.locator("li.provider", { hasText: "Local Claude" });
  await expect(item).toContainText("Key saved (kept on this device)");
  await expect(item).toContainText("Access granted");
  await expect(item).toContainText("Active");
  expect(await page.content()).not.toContain(KEY);

  await item.getByRole("button", { name: /Test connection/ }).click();
  await expect(item.locator(".result")).toHaveText(
    /^Connected in \d+ ms\. Structured output: the server accepts JSON schema mode \(best\)\.$/,
  );
  const [request] = provider.requests;
  expect(request?.path).toBe("/v1/messages");
  expect(request?.headers["x-api-key"]).toBe(KEY);
  expect(request?.headers["anthropic-version"]).toBe("2023-06-01");
  expect(request?.headers["anthropic-dangerous-direct-browser-access"]).toBeUndefined();
  expect(request?.body).toContain("Reply with the single word OK.");
  expect(request?.body).not.toContain("octo");
});

test("reports a rejected key with the mapped message (section 8)", async () => {
  provider.acceptKey = "the-right-key";
  const page = await openOptions();
  await addProvider(page, { key: KEY });
  const item = page.locator("li.provider");
  await item.getByRole("button", { name: /Test connection/ }).click();
  // The fake provider is a local address, so the message also covers a server that refuses
  // the extension (for example Ollama's origin list), not only a wrong key.
  await expect(item.locator(".result")).toContainText("Local Claude (127.0.0.1:");
  await expect(item.locator(".result")).toContainText("refused the request (status 401)");
  await expect(item.locator(".result")).toContainText("check it");
  // The panel shows the call and the reply, with the key hidden (REQ-PROV-8).
  const panel = item.locator("details.call-detail");
  await expect(panel).not.toHaveAttribute("open", "");
  await panel.getByText("Show request and response").click();
  await expect(panel.locator("pre")).toContainText("POST http://127.0.0.1:");
  await expect(panel.locator("pre")).toContainText("x-api-key: ***");
  await expect(panel.locator("pre")).toContainText("HTTP 401");
  expect(await panel.locator("pre").textContent()).not.toContain(KEY);
});

test("works with no key for a local gateway and custom headers (REQ-SEC-9)", async () => {
  const page = await openOptions();
  await page.getByRole("button", { name: "Add provider" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Gateway");
  await page.getByLabel("Provider type").selectOption("openai-compatible");
  await page.getByLabel("Base URL").fill(`http://127.0.0.1:${provider.port}/v1`);
  await page.getByLabel("Model").fill("m");
  await page.getByLabel("Extra headers").fill("X-Team: platform");
  await page.getByRole("button", { name: "Save provider" }).click();
  const item = page.locator("li.provider");
  await expect(item).toContainText("No key");
  await item.getByRole("button", { name: /Test connection/ }).click();
  await expect(item.locator(".result")).toHaveText(/^Connected in/);
  const [request] = provider.requests;
  expect(request?.path).toBe("/v1/chat/completions");
  expect(request?.headers["authorization"]).toBeUndefined();
  expect(request?.headers["x-team"]).toBe("platform");
});

test("keeps a session-only key out of persistent storage (REQ-SEC-5)", async () => {
  const page = await openOptions();
  await addProvider(page, { key: KEY, remember: false });
  await expect(page.locator("li.provider")).toContainText("until the browser closes");
  const worker = context.serviceWorkers()[0];
  const stored = await worker?.evaluate(async () => ({
    local: await chrome.storage.local.get(null),
    session: await chrome.storage.session.get(null),
  }));
  expect(JSON.stringify(stored?.local)).not.toContain(KEY);
  expect(JSON.stringify(stored?.session)).toContain(KEY);
});

test("validates provider fields with the spec's messages (section 3.2)", async () => {
  const page = await openOptions();
  await page.getByRole("button", { name: "Add provider" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Bad");
  await page.getByLabel("Base URL").fill("http://example.com");
  await page.getByLabel("Model").fill("two words");
  await page.getByLabel("Extra headers").fill("Authorization: x");
  await page.getByRole("button", { name: "Save provider" }).click();
  await expect(page.locator("#p-url-error")).toHaveText(
    "Enter a valid https URL (http is allowed only for localhost).",
  );
  await expect(page.locator("#p-model-error")).toHaveText("Enter a model name.");
  await expect(page.locator("#p-headers-error")).toHaveText("Header name not allowed.");
  await expect(page.getByLabel("Base URL")).toBeFocused();
  expect(provider.requests).toHaveLength(0);
});

test("exports without keys and rejects an invalid import (REQ-CFG-3)", async () => {
  const page = await openOptions();
  await addProvider(page, { key: KEY });
  await expect(page.locator("li.provider")).toContainText("Key saved");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export settings" }).click();
  const file = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of file) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  expect(text).toContain("Local Claude");
  expect(text).not.toContain(KEY);

  await page.locator("#import-file").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, diff: { contextLines: 99 } })),
  });
  await expect(page.locator("#status")).toHaveText(
    "Nothing was imported. Check these sections: diff.",
  );
  await page.locator("#import-file").setInputFiles({
    name: "null.json",
    mimeType: "application/json",
    buffer: Buffer.from("null"),
  });
  await expect(page.locator("#status")).toHaveText(
    "Nothing was imported. Check these sections: settings.",
  );
  await expect(page.locator("li.provider")).toHaveCount(1);
});

test("falls back per key and names it without values (REQ-CFG-2)", async () => {
  const worker = context.serviceWorkers()[0];
  await worker?.evaluate(() =>
    chrome.storage.local.set({
      settings: { diff: { contextLines: 987 }, filters: { comment: false } },
    }),
  );
  const page = await openOptions();
  const notice = page.locator(".notice");
  await expect(notice).toContainText("reset to their defaults: diff.");
  await expect(notice).not.toContainText("987");
  await expect(page.getByLabel("Comment-only changes")).not.toBeChecked();
  await expect(page.getByLabel("Context lines around each change")).toHaveValue("3");
});

test("filter settings reach the dialog through the service worker (REQ-CFG-1)", async () => {
  await context.addCookies([
    {
      name: "user_session",
      value: "1",
      domain: "github.com",
      path: "/",
      secure: true,
      sameSite: "Lax",
    },
  ]);
  const options = await openOptions();
  await options.getByLabel("Import reordering").uncheck();
  await options.getByLabel("Context lines around each change").fill("1");
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");

  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".summary")).toHaveText(
    "Showing 4 of 4 changed blocks in 2 files. Hidden: 1 renamed.",
  );
});

test("the dialog shows the active provider and switches it (REQ-PROV-6)", async () => {
  await context.addCookies([
    {
      name: "user_session",
      value: "1",
      domain: "github.com",
      path: "/",
      secure: true,
      sameSite: "Lax",
    },
  ]);
  const options = await openOptions();
  await addProvider(options, { name: "First" });
  await addProvider(options, { name: "Second" });
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".explainbar")).toContainText("Send code from");
  const select = page.getByLabel("AI provider");
  await expect(select).toContainText("Second");
  await select.selectOption({ label: "Second (test-model)" });
  await expect(page.getByRole("status").first()).toContainText("Provider changed");
  await options.reload();
  await expect(options.locator("li.provider", { hasText: "Second" })).toContainText("Active");
});

test("shows a field error for an out-of-range limit (REQ-A11Y-7)", async () => {
  const page = await openOptions();
  await page.getByLabel("Request timeout (milliseconds)").fill("4999");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByLabel("Request timeout (milliseconds)")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.getByLabel("Request timeout (milliseconds)")).toBeFocused();
  await expect(page.getByLabel("Parallel requests")).not.toHaveAttribute("aria-invalid", "true");
});

async function signIn(): Promise<void> {
  await context.addCookies([
    {
      name: "user_session",
      value: "1",
      domain: "github.com",
      path: "/",
      secure: true,
      sameSite: "Lax",
    },
  ]);
}

async function allowSending(): Promise<Page> {
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  await options.getByLabel("Sending code to a provider").selectOption("allow");
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");
  return options;
}

test("explains sections, labels them AI-generated, renders text only, and reuses the cache (REQ-AI-*)", async () => {
  await signIn();
  await allowSending();
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  const first = page.locator(".explain-text").first();
  await expect(first).toContainText("behavior <b>safely</b>.");
  await expect(first.locator("b")).toHaveCount(0);
  await expect(first.locator("code")).toHaveCount(1);
  await expect(page.locator(".explain-meta").first()).toContainText(
    "AI-generated by Local Claude (test-model)",
  );
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  const requests = provider.requests.length;
  expect(requests).toBeGreaterThan(0);

  // Every status line is kept, not only the latest, and the list scrolls on its own.
  const log = page.locator(".log");
  await expect(log.locator("summary")).toContainText("Activity log (");
  await log.locator("summary").click();
  const list = log.locator(".log-list");
  await expect(list).toContainText("estimated input tokens");
  await expect(list).toContainText("Explanations finished.");
  expect(await list.locator("li").count()).toBeGreaterThan(2);
  await expect(list).toHaveCSS("overflow-y", "auto");
  await expect(list).toHaveAttribute("tabindex", "0");

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".explain-text").first()).toBeVisible();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  expect(provider.requests.length).toBe(requests);
});

test("shows that a slow model is still working, then returns to the section count (REQ-UI-8)", async () => {
  await signIn();
  await allowSending();
  provider.delayMs = 2500;
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  const bar = page.locator(".explainbar");
  await expect(bar).toContainText(/Waiting for Local Claude \(test-model\): \d+ requests? open/);
  await expect(bar).toContainText("Each request times out after 90 s.");
  await expect(bar).toContainText(/[1-9] s so far/);
  await expect(bar).toContainText("Explanations finished.");
  await page.locator(".log summary").click();
  await expect(page.locator(".log-list")).toContainText("Sent request 1 to Local Claude");
});

test("has no accessibility violations in the dialog with explanations (REQ-A11Y-*)", async () => {
  await signIn();
  await allowSending();
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  await page.locator(".log summary").click();
  await page.locator(".context summary").click();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("keeps explanations when hidden changes are shown", async () => {
  await signIn();
  await allowSending();
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  const before = await page.locator(".explain-text").count();
  expect(before).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Show hidden changes" }).click();
  await expect(page.locator(".explain-text").first()).toBeVisible();
  expect(await page.locator(".explain-text").count()).toBeGreaterThanOrEqual(before);
});

async function openDialog(url: string, scheme?: "light" | "dark"): Promise<Page> {
  const page = await context.newPage();
  await page.goto(url);
  // The dialog copies the page's color mode when it opens, so set it first.
  if (scheme !== undefined) {
    await page.evaluate(
      (mode) => document.documentElement.setAttribute("data-color-mode", mode),
      scheme,
    );
  }
  await page.getByRole("button", { name: /TL;DR/ }).click();
  return page;
}

/** The body of the latest request that explains sections, not the overview request after them. */
const lastExplanationRequest = (): string | undefined =>
  provider.requests.filter((request) => request.body.includes("Section id:")).at(-1)?.body;

const explainRequests = (): number =>
  provider.requests.filter((r) => r.body.includes("tool_choice")).length;

test("asks before sending and sends nothing until the owner agrees (REQ-SEC-1)", async () => {
  await signIn();
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  const page = await openDialog("https://github.com/octo/repo/pull/12/files");
  const bar = page.locator(".explainbar");
  await expect(bar).toContainText("Send code from octo/repo to Local Claude (127.0.0.1:");
  await expect(bar).toContainText(
    "Secrets are redacted automatically, but redaction is not guaranteed.",
  );
  await expect(page.getByRole("button", { name: "Send once" })).toBeFocused();
  expect(explainRequests()).toBe(0);

  await page.getByText("Preview payload").click();
  const preview = page.locator(".payload");
  await expect(preview).toContainText("[REDACTED:api-key]");
  await expect(preview).not.toContainText("zzzzzzzz");
  await expect(preview).not.toContainText("hunter2");
  await expect(preview).not.toContainText(".env");

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(bar).toContainText("Explanations were not sent.");
  expect(explainRequests()).toBe(0);

  // The estimate shown with the prompt stays readable in the log after cancelling.
  await page.locator(".log summary").click();
  await expect(page.locator(".log-list")).toContainText("estimated input tokens");
  await expect(page.locator(".log-list")).toContainText("Explanations were not sent.");
});

test("'Send once' covers one dialog session and 'Always for this repo' is remembered and revocable (section 7.2)", async () => {
  await signIn();
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  let page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: "Send once" }).click();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  expect(explainRequests()).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  // Ending the grant is a message sent as the dialog closes; wait until the worker has it.
  await expect
    .poll(async () =>
      context
        .serviceWorkers()[0]
        ?.evaluate(
          async () =>
            Object.keys(
              ((await chrome.storage.session.get("onceGrants"))["onceGrants"] as
                object | undefined) ?? {},
            ).length,
        ),
    )
    .toBe(0);
  await page.close();

  // The grant ended with the dialog; clear the cache so the next run has something to send.
  await options.reload();
  await options.getByRole("button", { name: "Clear explanation cache" }).click();
  await expect(options.locator("#status")).toHaveText("Cleared the explanation cache.");
  page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.getByRole("button", { name: "Send once" })).toBeVisible();
  const before = explainRequests();
  await page.getByRole("button", { name: "Always for this repo" }).click();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  expect(explainRequests()).toBeGreaterThan(before);

  await options.reload();
  const item = options.locator("li.provider", { hasText: "octo/repo" });
  await expect(item).toContainText("Always send");
  await item.getByRole("button", { name: "Remove octo/repo" }).click();
  await expect(options.locator("#status")).toContainText(
    "Removed the saved decision for octo/repo",
  );
  await expect(options.getByText("No repository has been allowed yet.")).toBeVisible();
});

test("'Send once' in one tab does not cover another tab or dialog for the same repository", async () => {
  await signIn();
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  const first = await openDialog("https://github.com/octo/repo/pull/12/files");
  await first.getByRole("button", { name: "Send once" }).click();
  await expect(first.locator(".explainbar")).toContainText("Explanations finished.");
  const sent = explainRequests();
  // A second tab on the same repository and a different pull request is asked on its own.
  const second = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(second.getByRole("button", { name: "Send once" })).toBeVisible();
  expect(explainRequests()).toBe(sent);
  // Closing the second dialog does not end the first one's grant.
  await second.keyboard.press("Escape");
  await expect(first.locator("dialog")).toBeVisible();
});

test("warns when secret redaction is turned off", async () => {
  await signIn();
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  await options.getByLabel("Redact secrets before sending").uncheck();
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");
  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.locator(".explainbar")).toContainText(
    "secret redaction is turned off in settings",
  );
  await expect(page.locator(".explainbar")).not.toContainText("Secrets are redacted automatically");
});

test("says explanations are disabled when settings never send code", async () => {
  await signIn();
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  await options.getByLabel("Sending code to a provider").selectOption("deny");
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");
  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.locator(".explainbar")).toContainText(
    "AI explanations are disabled in settings.",
  );
  expect(explainRequests()).toBe(0);
});

test("the consent prompt is keyboard operable and passes axe in light and dark (REQ-A11Y-*)", async () => {
  await signIn();
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  for (const scheme of ["light", "dark"] as const) {
    const themed = await openDialog("https://github.com/octo/repo/pull/8/files", scheme);
    await expect(themed.locator("dialog")).toHaveAttribute("data-theme", scheme);
    await expect(themed.getByRole("button", { name: "Send once" })).toBeFocused();
    // Open the preview so its scroll region is scanned too.
    await themed.getByText("Preview payload").click();
    await expect(themed.getByRole("region", { name: "Payload that would be sent" })).toBeVisible();
    const results = await new AxeBuilder({ page: themed }).analyze();
    expect(results.violations, scheme).toEqual([]);
    await themed.close();
  }
  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.getByRole("button", { name: "Send once" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Always for this repo" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator(".explainbar")).toContainText("Explanations were not sent.");
  // Answering replaces the buttons; focus must stay inside the dialog.
  await expect(page.locator("dialog :focus")).toHaveCount(1);
  await options.emulateMedia({ colorScheme: "dark" });
  expect((await new AxeBuilder({ page: options }).analyze()).violations).toEqual([]);
});

test("lists every invalid field in a summary at the top of the form (REQ-A11Y-7)", async () => {
  const page = await openOptions();
  await page.getByLabel("Request timeout (milliseconds)").fill("4999");
  await page.getByLabel("Context lines around each change").fill("99");
  await page.getByRole("button", { name: "Save settings" }).click();
  const summary = page.locator(".error-summary");
  await expect(summary).toHaveAttribute("role", "alert");
  await expect(summary).toContainText("Fix 2 fields before saving");
  await expect(summary.getByRole("link", { name: /Request timeout/ })).toBeVisible();
  await summary.getByRole("link", { name: /Context lines/ }).click();
  await expect(page.getByLabel("Context lines around each change")).toBeFocused();
});

test("never sends excluded files and redacts secrets (REQ-SEC-2, REQ-SEC-3)", async () => {
  await signIn();
  await allowSending();
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/12/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  await expect(page.getByText("Excluded from AI.")).toBeVisible();
  const sent = provider.requests.map((r) => r.body).join("\n");
  expect(sent).toContain("[REDACTED:api-key]");
  expect(sent).not.toContain("zzzzzzzz");
  expect(sent).not.toContain("hunter2");
  expect(sent).not.toContain(".env");
});

test("sends the pull request description only when enabled, redacted (H-14)", async () => {
  await signIn();
  const options = await allowSending();
  const explainBodies = (): string =>
    provider.requests
      .filter((r) => r.body.includes("tool_choice"))
      .map((r) => r.body)
      .join("\n");

  // Off by default: nothing from the description is sent.
  let page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  expect(explainBodies()).not.toContain("Rounds prices to cents");
  // The dialog says so: the log names the setting and the context box shows no description.
  await page.locator(".log summary").click();
  await expect(page.locator(".log-list")).toContainText(
    "Pull request description: not included (turned off in settings).",
  );
  await page.locator(".context summary").click();
  await expect(page.locator(".context")).toContainText("Turned off in settings.");
  await page.close();

  await options.getByLabel("Include the pull request description").check();
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");
  await options.getByRole("button", { name: "Clear explanation cache" }).click();
  await expect(options.locator("#status")).toHaveText("Cleared the explanation cache.");
  provider.requests.length = 0;
  // The Files changed view has no description on the page; it is fetched from the PR page.
  page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  const sent = explainBodies();
  expect(sent).toContain("Pull request description (data)");
  expect(sent).toContain("Rounds prices to cents");
  expect(sent).toContain("[REDACTED:api-key]");
  expect(sent).not.toContain("dddddddd");
  // What was sent is shown in the dialog, redacted, and named in the log.
  await page.locator(".context summary").click();
  const shown = page.locator(".context-text").last();
  await expect(shown).toContainText("Rounds prices to cents");
  await expect(shown).toContainText("[REDACTED:api-key]");
  await expect(shown).not.toContainText("dddddddd");
  await page.locator(".log summary").click();
  await expect(page.locator(".log-list")).toContainText("Pull request description: included (");
  await expect(page.locator(".log-list")).not.toContainText("dddddddd");
});

test("ranks sections by review priority when enabled, and the order can be toggled (REQ-UI-10)", async () => {
  await signIn();
  const options = await allowSending();
  await options.getByLabel("Rank sections by review priority").check();
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");

  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  const paths = (): Promise<string[]> =>
    page
      .locator(".sections > details")
      .evaluateAll((nodes) => nodes.map((n) => n.dataset["path"] ?? ""));
  const badges = (): Promise<string[]> => page.locator(".badge.priority").allTextContents();

  // Highest priority first: the README rates 5, the source file 2.
  const sorted = await paths();
  expect(sorted[0]).toBe("README.md");
  expect(await badges()).toContain("Review priority 5/5");
  const sort = page.getByRole("button", { name: "Sort by review priority" });
  await expect(sort).toHaveAttribute("aria-pressed", "true");

  // Back to page order, then to priority order again.
  await sort.click();
  await expect(sort).toHaveAttribute("aria-pressed", "false");
  const original = await paths();
  expect(original[0]).toBe("src/pricing.ts");
  expect([...original].sort()).toEqual([...sorted].sort());
  await sort.click();
  expect(await paths()).toEqual(sorted);

  // The log names what happened.
  await page.locator(".log summary").click();
  await expect(page.locator(".log-list")).toContainText("Sections in page order.");
  await expect(page.locator(".log-list")).toContainText(
    "Sections sorted by review priority, highest first.",
  );
});

test("shows no priority and no sort button when ranking is off", async () => {
  await signIn();
  await allowSending();
  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  await expect(page.locator(".badge.priority")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sort by review priority" })).toBeHidden();
});

test("clears the explanation cache from settings", async () => {
  await signIn();
  const options = await allowSending();
  const page = await context.newPage();
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  const requests = provider.requests.length;
  await options.getByRole("button", { name: "Clear explanation cache" }).click();
  await expect(options.locator("#status")).toHaveText("Cleared the explanation cache.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  expect(provider.requests.length).toBeGreaterThan(requests);
});

test("has no accessibility violations on the settings page (REQ-A11Y-*)", async () => {
  const page = await openOptions();
  await addProvider(page, { key: KEY });
  await page.getByRole("button", { name: "Add provider" }).click();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("a content script cannot read stored keys or settings (REQ-SEC-4)", async () => {
  const options = await openOptions();
  await addProvider(options, { key: KEY });
  await expect(options.locator("li.provider")).toContainText("Key saved");

  await context.addCookies([
    {
      name: "user_session",
      value: "1",
      domain: "github.com",
      path: "/",
      secure: true,
      sameSite: "Lax",
    },
  ]);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const isolated: number[] = [];
  cdp.on("Runtime.executionContextCreated", (event) => {
    const aux = event.context.auxData as { type?: string } | undefined;
    if (aux?.type === "isolated" && event.context.origin.startsWith("chrome-extension://")) {
      isolated.push(event.context.id);
    }
  });
  await cdp.send("Runtime.enable");
  await page.goto("https://github.com/octo/repo/pull/8/files");
  await expect(page.getByRole("button", { name: /TL;DR/ })).toBeVisible();
  expect(isolated.length).toBeGreaterThan(0);

  const contextId = isolated.at(-1);
  if (contextId === undefined) throw new Error("no content script context");
  const attempt = await cdp.send("Runtime.evaluate", {
    contextId,
    awaitPromise: true,
    returnByValue: true,
    expression: `chrome.storage.local.get(null).then(
      (items) => JSON.stringify(items),
      (error) => "DENIED: " + String(error && error.message),
    )`,
  });
  const value = String(attempt.result.value ?? attempt.exceptionDetails?.text ?? "");
  expect(value).not.toContain(KEY);
  expect(value).not.toContain("secrets");
  expect(value).not.toContain("Local Claude");
});

test("adds the Chrome built-in model and downloads it from Test connection (REQ-PROV-7)", async () => {
  const page = await openOptions();
  await page.evaluate(() => {
    const target = globalThis as unknown as { LanguageModel: unknown };
    target.LanguageModel = {
      availability: () => Promise.resolve("downloadable"),
      create: (options: { monitor?: (monitor: EventTarget) => void }) => {
        const monitor = new EventTarget();
        options.monitor?.(monitor);
        monitor.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 0.5 }));
        return Promise.resolve({ prompt: () => Promise.resolve("{}"), destroy: () => undefined });
      },
    };
  });
  await page.getByRole("button", { name: /Add Chrome built-in model/ }).click();
  const item = page.locator("li.provider", { hasText: "Chrome built-in model" });
  await expect(item).toContainText("runs on this device");
  await expect(item).toContainText("Active");
  await expect(item.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Add Chrome built-in model/ })).toHaveCount(0);
  await item.getByRole("button", { name: /Test connection/ }).click();
  await expect(item.locator(".result")).toHaveText(/^The built-in model is ready \(\d+ ms\)\.$/);
});

test("explains why the built-in model cannot be used on an unsupported device (REQ-PROV-7)", async () => {
  const page = await openOptions();
  await page.evaluate(() => {
    (globalThis as unknown as { LanguageModel: unknown }).LanguageModel = {
      availability: () => Promise.resolve("unavailable"),
      create: () => Promise.reject(new Error("not reached")),
    };
  });
  await page.getByRole("button", { name: /Add Chrome built-in model/ }).click();
  const item = page.locator("li.provider", { hasText: "Chrome built-in model" });
  await item.getByRole("button", { name: /Test connection/ }).click();
  await expect(item.locator(".result")).toContainText("cannot run the built-in model");
});

test("explains in the browser language by default and in the chosen language otherwise", async () => {
  await signIn();
  const options = await allowSending();
  const select = options.getByLabel("Explanation language");
  await expect(select).toHaveValue("auto");
  await expect(select.locator("option").first()).toHaveText(/^Browser language \(.+\)$/);

  const first = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(first.locator(".explainbar")).toContainText("Explanations finished.");
  expect(lastExplanationRequest()).toMatch(/Write every summary in English/);

  await select.selectOption("French");
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");
  provider.requests.length = 0;
  const second = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(second.locator(".explainbar")).toContainText("Explanations finished.");
  expect(lastExplanationRequest()).toMatch(/Write every summary in French/);
});

test("adds the call and reply of a failed request to the activity log when asked (REQ-PROV-8)", async () => {
  await signIn();
  const options = await allowSending();
  provider.acceptKey = "the-right-key";

  const quiet = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(quiet.locator(".explainbar")).toContainText("could not be explained");
  await quiet.locator("details.log > summary").click();
  await expect(quiet.locator(".log-items")).toContainText("A section failed");
  await expect(quiet.locator(".log-items details.call-detail")).toHaveCount(0);

  await options.getByLabel("Show request and reply details for failed explanations").check();
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");
  const shown = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(shown.locator(".explainbar")).toContainText("could not be explained");
  await shown.locator("details.log > summary").click();
  const panel = shown.locator(".log-items details.call-detail").first();
  await panel.getByText("Show request and response").click();
  await expect(panel.locator("pre")).toContainText("x-api-key: ***");
  await expect(panel.locator("pre")).toContainText("HTTP 401");
  expect(await panel.locator("pre").textContent()).not.toContain(KEY);
});

test("writes an overview and re-rates the sections together, with reasons (REQ-AI-10, REQ-UI-11)", async () => {
  await signIn();
  const options = await allowSending();
  await options.getByLabel("Rank sections by review priority").check();
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");

  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  const overview = page.locator("section.overview");
  await expect(overview).toContainText("Overview of the pull request: a small change.");
  await expect(overview).toContainText("AI-generated by Local Claude (test-model)");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  // The second pass sees summaries, not code, and its reasons show under each section.
  const second = provider.requests.filter((request) => request.body.includes("Id: s1")).at(-1);
  expect(second?.body).toContain("Summary: Changes");
  expect(second?.body).not.toContain("Section id:");
  await expect(page.locator(".explain-reason").first()).toContainText(
    "Why this priority: Reason for s",
  );
  await expect(page.locator(".badge.priority").first()).toContainText("Review priority 5/5");

  // A second open reuses both the explanations and the overview.
  const before = provider.requests.length;
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /TL;DR/ }).click();
  await expect(page.locator("section.overview")).toContainText("Overview of the pull request");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  expect(provider.requests.length).toBe(before);
});

test("skips the overview when it is turned off", async () => {
  await signIn();
  const options = await allowSending();
  await options.getByLabel("Write a pull request overview").uncheck();
  await options.getByRole("button", { name: "Save settings" }).click();
  await expect(options.locator("#status")).toHaveText("Saved settings.");
  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  await expect(page.locator("section.overview")).toBeHidden();
  expect(provider.requests.some((request) => request.body.includes("Id: s1"))).toBe(false);
});

test("copies the explanations as Markdown from the dialog (REQ-UI-12)", async () => {
  await signIn();
  await allowSending();
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "https://github.com",
  });
  const page = await openDialog("https://github.com/octo/repo/pull/8/files");
  const copy = page.getByRole("button", { name: "Copy as Markdown" });
  await expect(copy).toBeVisible();
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  await copy.click();
  await expect(page.locator('div[role="status"]')).toContainText(
    /Copied \d+ sections? as Markdown\./,
  );
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("# octo/repo #8:");
  expect(text).toContain("AI-generated by Local Claude (test-model)");
  expect(text).toContain("## Overview");
  expect(text).toContain("Overview of the pull request: a small change.");
  expect(text).toContain("- Category: logic");
  expect(text).not.toContain("<b>");
});

test("shows GitLab as allowed in settings, and explains a GitLab merge request (D-20)", async () => {
  await context.addCookies([
    {
      name: "_gitlab_session",
      value: "1",
      domain: "gitlab.com",
      path: "/",
      secure: true,
      sameSite: "Lax",
    },
  ]);
  const options = await allowSending();
  const site = options.locator("li.site", { hasText: "GitLab (gitlab.com)" });
  // The e2e build already holds the permission, because the prompt cannot be driven here.
  await expect(site).toContainText("Allowed.");
  await expect(site.getByRole("button", { name: "Stop using on GitLab" })).toBeVisible();

  const page = await openDialog("https://gitlab.com/octo/repo/-/merge_requests/8/diffs");
  await expect(page.locator(".explainbar")).toContainText("Explanations finished.");
  await expect(page.locator("section.overview")).toBeVisible();
  expect(provider.requests.length).toBeGreaterThan(0);
});
