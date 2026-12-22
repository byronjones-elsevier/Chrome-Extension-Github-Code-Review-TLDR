import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const DIFF_HOST = "patch-diff.githubusercontent.com";

function page(title: string, withAnchor: boolean): string {
  return `<!doctype html>
<html lang="en" data-color-mode="light">
  <head><meta charset="utf-8"><title>${title}</title></head>
  <body>
    <main>
      <h1><span class="js-issue-title">${title}</span></h1>
      ${withAnchor ? '<div class="pr-review-tools"></div>' : ""}
    </main>
  </body>
</html>`;
}

export interface FakeGitHub {
  port: number;
  close: () => Promise<void>;
}

/**
 * Serves a stand-in for github.com and patch-diff.githubusercontent.com over
 * HTTPS. It reproduces the real redirect from `.diff` to the second host, which
 * sends no CORS headers, and requires a `user_session` cookie like a private repo.
 */
/** A pull request that touches an excluded file and contains something that looks like a key. */
const SECRET_DIFF = [
  "diff --git a/.env b/.env",
  "--- a/.env",
  "+++ b/.env",
  "@@ -1,1 +1,2 @@",
  " A=1",
  "+DB_PASSWORD=hunter2-hunter2-hunter2",
  "diff --git a/src/client.ts b/src/client.ts",
  "--- a/src/client.ts",
  "+++ b/src/client.ts",
  "@@ -1,2 +1,3 @@",
  " const a = 1;",
  `+const apiKey = "sk-${"z".repeat(30)}";`,
  " export { a };",
  "",
].join("\n");

export async function startFakeGitHub(): Promise<FakeGitHub> {
  const dir = mkdtempSync(path.join(tmpdir(), "gfd-e2e-"));
  const key = path.join(dir, "key.pem");
  const cert = path.join(dir, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=github.com",
      "-addext",
      `subjectAltName=DNS:github.com,DNS:gitlab.com,DNS:${DIFF_HOST}`,
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  const diff = readFileSync("tests/fixtures/mixed.diff", "utf8");

  const server: Server = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (request, response) => {
      const host = request.headers.host?.split(":")[0] ?? "";
      const url = new URL(request.url ?? "/", "https://github.com");
      const html = (body: string): void => {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(body);
      };
      if (host === "gitlab.com") {
        // GitLab serves the diff itself, and sends an anonymous visitor to its sign-in page.
        if (url.pathname === "/users/sign_in") return html(page("Sign in", false));
        const mr = /^\/(.+)\/-\/merge_requests\/(\d+)(\.diff|\/diffs)?$/.exec(url.pathname);
        if (mr === null) return html(page("Not a merge request", false));
        if (mr[3] === ".diff") {
          if (!(request.headers.cookie ?? "").includes("_gitlab_session=1")) {
            response.writeHead(302, { location: "/users/sign_in" });
            response.end();
            return;
          }
          response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
          response.end(diff);
          return;
        }
        const title = "Fix pricing";
        return html(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} (!${mr[2]}) · Merge requests · ${mr[1]} · GitLab</title></head><body><main>${(mr[1] ?? "").startsWith("group/") ? "" : '<div class="detail-page-header"><div class="detail-page-header-actions"></div></div>'}<div class="detail-page-description"><div class="description"><div class="md"><p>Rounds prices to cents.</p></div></div>${url.pathname.endsWith("/diffs") ? '<div class="gl-ml-auto gl-flex"><div class="btn-group" role="group"><button aria-label="Expand all files" type="button">+</button></div><div>Preferences</div></div>' : ""}<div class="emoji-block emoji-list-container js-noteable-awards"><div class="awards js-awards-block"><button type="button" class="btn">👍 0</button></div></div></div></main></body></html>`,
        );
      }
      if (host === DIFF_HOST) {
        response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        response.end(url.pathname.includes("/pull/12") ? SECRET_DIFF : diff);
        return;
      }
      if (url.pathname === "/login") return html(page("Sign in", false));
      if (url.pathname.endsWith(".diff")) {
        if (!(request.headers.cookie ?? "").includes("user_session=1")) {
          response.writeHead(302, { location: "/login" });
          response.end();
          return;
        }
        response.writeHead(302, { location: `https://${DIFF_HOST}/raw${url.pathname}` });
        response.end();
        return;
      }
      if (url.pathname === "/octo/repo/pull/9") return html(page("No anchor here", false));
      if (url.pathname.startsWith("/octo/repo/pull/11")) {
        // GitHub's "new experience" toolbar: hashed class names, stable telemetry attribute.
        return html(
          page("New experience", false).replace(
            "</main>",
            `<div class="toolbar"><div class="container-show-on-sm__AbC123"><button type="button" data-telemetry-action="pull_requests.diff_settings.open_menu" aria-label="Diff settings">&#9881;</button></div></div></main>`,
          ),
        );
      }
      if (url.pathname === "/octo/repo/pull/13") {
        // The new experience's Conversation header: the actions row holds the Preview menu,
        // the Code menu, and the notification bell (markup trimmed from a real page).
        return html(
          page("New conversation header", false).replace(
            "</main>",
            `<div class="prc-PageHeader-Actions-wawWm flex-items-center gap-2 position-relative" data-component="PH_Actions"><div class="Launcher__vqrsva"><button aria-label="Preview: Overview preview options" aria-haspopup="true"><span data-component="Label">Preview</span></button></div><div class="d-flex gap-2"><button data-component="Button" type="button" aria-label="Code">Code</button><button data-component="IconButton" type="button" data-telemetry-action="pull_requests.notifications.unsubscribe" aria-label="Unsubscribe">Bell</button></div></div></main>`,
          ),
        );
      }
      if (url.pathname === "/octo/repo/pull/10") {
        // Only a hidden header copy exists, like a sticky header that is not showing.
        return html(
          page("Hidden anchor", false).replace(
            "</main>",
            '<div class="pr-review-tools" style="display:none"></div></main>',
          ),
        );
      }
      if (url.pathname === "/octo/repo/pull/8") {
        // The Conversation view carries the description; the Files changed view does not.
        return html(
          page("Fix pricing", true).replace(
            "</main>",
            `<div class="js-discussion"><div class="js-comment-body"><p>Rounds prices to cents.</p><p>Staging key sk-${"d".repeat(30)}</p></div></div></main>`,
          ),
        );
      }
      return html(page("Fix pricing", true));
    },
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
