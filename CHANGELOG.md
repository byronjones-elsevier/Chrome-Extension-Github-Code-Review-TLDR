# CHANGELOG

Newest first. Git facts (pull request, merge time, commit ids) are read from git
and are not recorded here.

## Entries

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
