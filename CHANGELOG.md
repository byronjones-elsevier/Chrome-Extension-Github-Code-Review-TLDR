# CHANGELOG

Newest first. Git facts (pull request, merge time, commit ids) are read from git
and are not recorded here.

## Entries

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
