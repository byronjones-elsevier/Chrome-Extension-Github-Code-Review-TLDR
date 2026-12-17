# CHANGELOG

Newest first. Git facts (pull request, merge time, commit ids) are read from git
and are not recorded here.

## Entries

---

### feat/m3-settings-providers: settings page, provider adapters, key custody, test connection

- Branch: `feat/m3-settings-providers`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T19:26:55Z
- What it did:
  - Added `zod` (4.6.7) and the settings schema with per-key fallback, strict validation for imports, provider validation with the spec's messages, and defaults tied to the spec by a drift test (REQ-CFG-1 to 4, REQ-PROV-2).
  - Added the options page: provider add, edit, delete, make active, test connection, revoke access, "Remember API key on this device", extra headers, filter, diff, privacy, explanation and limit settings, export without keys, and validated import. Saving a provider requests its origin permission from the click (REQ-PROV-3, 4, 6).
  - Added the Anthropic and OpenAI-compatible adapters, a single provider caller that omits credentials, refuses redirects, enforces a timeout, maps every failure to a code, and falls back from `json_schema` to `json_object` once and remembers it (REQ-PROV-1, 5, section 8).
  - Key custody: keys live only in `secrets`, in `storage.local` or `storage.session` by choice; `storage.local` is restricted to trusted contexts, the options page reaches keys only through worker messages, and the page gets filters and context lines from a `settings` message (REQ-SEC-4, 5). The dialog now uses those settings instead of fixed values.
  - Spec: added message rows, the `bad_request` error code, key-custody wording, file map, dependency pin, and e2e notes.
  - Review fixes (Copilot): persistent keys are refused when the access restriction fails; key writes are serialized and write before deleting; imports drop keys that would reach another origin; strict validation requires a settings object of version 1 and names the invalid field; credential-bearing header names are rejected; extra headers replace defaults case-insensitively; worker failures return a structured reply; the dialog shows and switches the active provider (REQ-PROV-6); page defaults moved to a module that does not load zod; dark-mode button contrast; visible status messages; focus kept after redraws; Test connection handles a rejected message.
- Spec and docs: ENGINEERING.md REQ-SEC-4, sections 3.5, 3.6, 6.3, 8, 9, 11.1.1; HANDOFF (H-4 narrowed, H-10 earlier removed).
- Verification: unit tests for the schema, storage, both adapters, error mapping, retry fallback, and the message handlers; end-to-end tests of the options page against a local fake provider (add, test, rejected key, no key with custom header, session-only key, validation messages, export and import, invalid stored settings, settings reaching the dialog, axe scan). One end-to-end test reads storage from the content script's isolated world; I confirmed it fails when the access-level restriction is removed and passes with it. Typecheck, lint, format check, Markdown lint, build, and `npm audit` pass locally. Not exercised: a real provider API (H-4) and Chrome's real permission prompt, which Playwright cannot answer.
- Notes: Restricting `storage.local` applies to the whole area, which is why the content script cannot read settings directly. My first e2e run failed on ambiguous test labels, not on product code.

---

### feat/m2-filters: hide formatting, comment, import-reorder, move, and rename changes

- Branch: `feat/m2-filters`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T18:39:22Z
- What it did:
  - Added the lexer, language table, level 2 normalization, per-block classifier, import-statement parser, and move detector, all pure `core/*` (REQ-FILT-1 to 9).
  - Resolved H-10: sections now carry display rows. In the focused view a hidden block inside a window is one placeholder row; the "Show hidden changes" toggle (REQ-DIFF-6) switches to a second section list where hidden blocks are labeled and their lines shown. Added a "Moved code" list and hidden counts in the summary line.
  - Changed the precedence to rename, formatting, comment, import reorder, move, material (a move can only be a block that is still material), and rewrote sections 5.2 to 5.4 and 5.8 to match, with new section 5.9.
  - Made several rules stricter than the first draft of the spec so that changes that matter stay visible: a `;` is kept before a line that could continue the statement, after `if (...)`, and where the following line is unknown; CSS only drops `;` before `}`; array-hole and Rust one-tuple commas are kept; tool and compiler directive comments stay material; import blocks must carry the same comments; PHP quote changes are material; plain JSON never drops commas. Added Python quote equivalence.
- Spec and docs: ENGINEERING.md REQ-FILT-1 to 9, REQ-DIFF-6, sections 4.2, 5.2 to 5.4, 5.8, 5.9, 6.3; HANDOFF.
- Verification: a table of 56 classification cases (including adversarial ones, a CRLF stability check, and disabled-filter checks), move-detection tests, a test that runs the section 5.8 example through the real pipeline, and an end-to-end test of the placeholder, the toggle, and an axe scan of the all-changes view. Typecheck, lint, format check, Markdown lint, unit and end-to-end tests, build, and `npm audit` pass locally. Not exercised: real pull requests (hide and false-hide rates are unmeasured).
- Notes: The lexer sees one block, so whitespace inside a multi-line string that begins above the block can be read as code (documented in section 5.2). The first run of the new classification table passed entirely, so I strengthened the regex case until it would fail without the backslash guard.

---

### fix/dialog-fixed-header: keep the dialog header and close button fixed while scrolling

- Branch: `fix/dialog-fixed-header`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer; reported the defect); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T18:22:01Z
- What it did:
  - Reproduced the defect on a real public GitHub page: the visually hidden text in the diff table is absolutely positioned and its containing block was the dialog, which gave the dialog about 1,260 px of its own scroll range. Scrolling past the end of the content scrolled the dialog and moved the header away.
  - The dialog now clips (`overflow: hidden`), the content area is the containing block for hidden text and can shrink, and the header does not shrink (REQ-UI-2).
  - Added an end-to-end test asserting the dialog has no scrollable overflow and the header does not move.
- Spec and docs: ENGINEERING.md REQ-UI-2.
- Verification: the new test failed before the change (dialog scrolled 336 px) and passes after; the probe on a real public pull request shows the dialog's scroll height equal to its client height. Typecheck, lint, format, Markdown lint, unit and end-to-end tests, build, and `npm audit` pass locally. Not exercised: the owner's browser.
- Notes: My first version of the test passed without the fix because it only checked that the content area scrolled; it now checks the dialog itself.

### feat/m1-page-and-diff: button, diff fetch, parser, and unfiltered focused diff dialog

- Branch: `feat/m1-page-and-diff`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T17:18:29Z
- What it did:
  - Found that GitHub redirects `.diff` to `patch-diff.githubusercontent.com`, which sends no CORS headers, so a content script cannot read it. Moved the fetch to the service worker, added that host permission, and recorded the change in REQ-PAGE-4, 3.4, 3.5, 7.4, and D-1.
  - Added the unified diff parser, change blocks, section grouping, summary line, and file listings (REQ-DIFF-1 to 6), all pure and free of `chrome.*`.
  - Added the service-worker diff fetch with a 5 MB streaming cap, redirect and sign-in handling, error mapping, and sender validation.
  - Added the TL;DR button with Turbo-aware mounting and a fixed-position fallback, and the modal dialog in a shadow root (closed in the shipped build) with keyboard, focus, live-region, and color-mode support.
  - Added Playwright and axe end-to-end tests against a local HTTPS stand-in for GitHub, with an `--e2e` build that opens shadow roots.
  - Added the end-to-end steps to the CI workflow.
  - Made button placement robust after a signed-in test showed no button: anchors must be visible, the fixed fallback applies when they are not, and a debounced DOM observer re-places the button after page re-renders (REQ-PAGE-2, REQ-PAGE-3), with two end-to-end tests.
  - Accepted `/pull/<n>/changes` as the Files changed view (REQ-PAGE-1), found when a tester's button never appeared.
- Spec and docs: ENGINEERING.md REQ-PAGE-1 to 6, REQ-DIFF-1 to 6, REQ-UI-1 to 4, sections 3.3 to 3.5, 4.2, 4.4, 6.3, 7.4, 8, 9, 10.1, 11.1.1, D-1, D-5; README; HANDOFF.
- Verification: typecheck, lint, format check, Markdown lint, unit tests, end-to-end tests including an axe scan of the dialog, build, and `npm audit` pass locally. A test proves the premise: a page-context fetch of the diff URL is blocked. The worker request carried a `SameSite=Lax` cookie in the e2e run. The manually triggered CI workflow, including the end-to-end steps, passed on GitHub for this branch. Verified manually by the owner on a private repository's pull request with the production build: the button appeared at the fixed bottom-right position on the conversation, `/files`, and `/changes` views, and the diff loaded in the dialog. The header anchors work in GitHub's classic UI (button beside "Review changes") but not in its new experience, which uses the fixed fallback. A rule for the new experience's Files changed toolbar (beside the Diff settings gear) was then added from markup the owner supplied; it is tested against a mock of that markup only (HANDOFF H-11).
- Notes: The worked example in the spec (and its fixture) had hunk counts that disagreed with its body; the parser exposed it. Both are fixed and a test now ties the spec example to the fixture. The first e2e run browsed real github.com because a system proxy bypassed the host mapping; `--no-proxy-server` fixed it. Items moved to HANDOFF: H-9, H-10, H-11.

---

### feat/m0-scaffold: TypeScript, Vite, lint, test, CI, and manifest scaffold

- Branch: `feat/m0-scaffold`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T16:14:39Z
- What it did:
  - Added the TypeScript (strict) and Vite multi-entry build: background worker, content script, options page, manifest.
  - Added eslint, prettier, markdownlint, and vitest, with exact dependency pins (ENGINEERING.md section 9).
  - Added `parsePullRoute` and `diffUrl` (REQ-PAGE-1, REQ-PAGE-4) with tests, a minimal service worker (toolbar click opens settings), and a minimal options page.
  - Added spec-drift tests for the manifest block and for git facts in this file, and `npm run changelog:status`.
  - Added the extension icon (a diff page under a magnifying glass): `assets/icon.svg` source, rendered PNGs in `src/icons/`, `npm run icons`, and manifest `icons` and `action.default_icon` (spec 3.4).
  - Cleared the four low-severity audit findings (KaTeX prototype pollution, reached through `markdownlint-cli2`) with an npm `overrides` pin of `katex` to 0.18.2, the first patched release.
  - Added a manual-by-default CI workflow with SHA-pinned actions, Dependabot, the MIT license, and `.nvmrc`.
- Spec and docs: ENGINEERING.md sections 2.1 (REQ-PAGE-1 exact route rule), 9, 10.1, 10.2; README, HANDOFF.
- Verification: typecheck, lint, format check, 17 unit tests, build, package, and `npm audit --omit=dev` pass locally. The spec-drift test was shown to fail when the manifest block in the spec was altered, then restored. Not exercised: the CI workflow on GitHub, loading the build in Chrome, Markdown lint of the final tree (see HANDOFF).
- Notes: TypeScript 7.0.2 was rejected because `typescript-eslint` 8.76.0 supports `<6.1.0`; 6.0.3 is pinned. Items moved to HANDOFF: first CI run (H-7). Review fixes: watch mode now recopies the manifest and icons on change, and packaging recreates the zip so stale files cannot remain.

---

### docs/engineering-spec: specification and project scaffolding

- Branch: `docs/engineering-spec`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T16:04:33Z
- What it did:
  - Wrote the full specification (design review, requirements, algorithms, security model, decisions).
  - Recorded owner decisions: name "GitHub Focused Diff", github.com only, all four immaterial classes hidden, any provider with safeguards, consent `ask`, key persistence with a remember opt-out, Chrome 120 minimum.
  - Added `AGENTS.md`, `agents/` topic copies, `README.md`, `HANDOFF.md`, `CHANGELOG.md`.
- Spec and docs: all of ENGINEERING.md (new).
- Verification: `git diff --check` clean. Markdown lint not run (registry unreachable). No code exists.
- Notes: Dependency versions could not be looked up; moved to HANDOFF H-1.
