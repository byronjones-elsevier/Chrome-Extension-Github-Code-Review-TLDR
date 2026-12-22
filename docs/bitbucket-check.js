// Bitbucket Cloud diff-access check (D-20, F3).
//
// Question: can a signed-in browser session read a pull request's diff, and from
// which address? The answer picks how Bitbucket support is built:
//   (a) the web app's own address on bitbucket.org, using the session cookie;
//   (b) public repositories only, from api.bitbucket.org without credentials;
//   (c) a stored access token, if neither works for a private repository.
//
// How to run (about two minutes, no installation):
//   1. Sign in to bitbucket.org and open a pull request in a PRIVATE workspace,
//      for example https://bitbucket.org/<workspace>/<repo>/pull-requests/<number>.
//   2. Open the browser's developer tools, go to the Console, paste this whole
//      file, and press Enter. (If the console asks you to type "allow pasting",
//      do so.)
//   3. Copy the printed "RESULT" block and send it back.
//   4. Optional: run it once more on a pull request in a PUBLIC repository.
//
// What it does: it makes read-only GET requests from the page, using the page's
// own session. It does not read cookies, tokens or storage. It prints only status
// codes, content types, sizes, and the kind of reply. Workspace, repository and
// commit names are replaced by placeholders, and no diff text is printed.
(async () => {
  const match = location.pathname.match(/^\/([^/]+)\/([^/]+)\/pull-requests\/(\d+)/);
  if (location.hostname !== "bitbucket.org" || match === null) {
    console.log(
      "Open a pull request page first: https://bitbucket.org/<workspace>/<repo>/pull-requests/<number>",
    );
    return;
  }
  const [, workspace, repo, id] = match;
  const path = `repositories/${workspace}/${repo}/pullrequests/${id}`;

  const redact = (url) =>
    url
      .split(encodeURIComponent(workspace))
      .join("<ws>")
      .split(encodeURIComponent(repo))
      .join("<repo>")
      .replace(/[0-9a-f]{12,40}/g, "<hash>")
      .replace(/(pullrequests|pull-requests)\/\d+/g, "$1/<id>")
      .replace(/[?#].*$/, "");

  const kindOf = (text) => {
    if (text.startsWith("diff --git")) return "unified diff";
    if (/^\s*</.test(text)) return "HTML page (probably a sign-in page)";
    if (text.startsWith("{")) return "JSON";
    return text.length === 0 ? "empty" : "other text";
  };

  async function probe(label, url, init) {
    const result = { label, address: redact(url) };
    try {
      const response = await fetch(url, { redirect: "follow", method: "GET", ...init });
      const text = await response.text();
      result.status = response.status;
      result.redirected = response.redirected;
      result.finalAddress = redact(response.url);
      result.contentType = (response.headers.get("content-type") || "").split(";")[0];
      result.bytes = text.length;
      result.kind = kindOf(text);
      result.ok = response.ok && result.kind === "unified diff";
      if (result.kind === "unified diff") {
        result.files = (text.match(/^diff --git /gm) || []).length;
      }
      if (result.kind === "JSON") {
        try {
          const body = JSON.parse(text);
          result.jsonKeys = Object.keys(body).slice(0, 8);
          const message = body.error && body.error.message;
          if (typeof message === "string") result.errorMessage = message.slice(0, 120);
        } catch {
          result.kind = "JSON (unreadable)";
        }
      }
    } catch (error) {
      result.ok = false;
      result.outcome = `request failed (${error.name}); for another address this usually means the browser blocked it`;
    }
    return result;
  }

  const own = { credentials: "same-origin" };
  const results = [
    await probe("A same-origin web-app API, diff", `/!api/2.0/${path}/diff`, own),
    await probe("A2 same-origin web-app API, diffstat", `/!api/2.0/${path}/diffstat`, own),
    await probe("A3 same-origin internal API, diff", `/!api/internal/${path}/diff`, own),
    await probe(
      "A4 same-origin page address, diff",
      `/${workspace}/${repo}/pull-requests/${id}/diff`,
      own,
    ),
    await probe(
      "B api.bitbucket.org with the session (cross-origin)",
      `https://api.bitbucket.org/2.0/${path}/diff`,
      { credentials: "include" },
    ),
    await probe(
      "C api.bitbucket.org without credentials (public repositories)",
      `https://api.bitbucket.org/2.0/${path}/diff`,
      { credentials: "omit" },
    ),
  ];

  const works = (prefix) => results.some((r) => r.label.startsWith(prefix) && r.ok);
  let verdict;
  if (["A ", "A3", "A4"].some(works)) {
    verdict = "(a) a signed-in session can read the diff from bitbucket.org itself";
  } else if (works("B")) {
    verdict = "(a) via api.bitbucket.org: the session works across origins";
  } else if (works("C")) {
    verdict = "(b) only anonymous access works: public repositories only";
  } else {
    verdict = "(c) no session access found: a stored token would be needed";
  }

  console.table(
    results.map(({ label, status, kind, ok }) => ({
      label,
      status: status ?? "-",
      kind: kind ?? "-",
      ok,
    })),
  );
  console.log(
    `RESULT\n${JSON.stringify({ repository: "private or public? (edit before sending)", verdict, results }, null, 2)}`,
  );
})();
