# HANDOFF

Outstanding work only. Last updated: 2026-12-17T17:18:29Z

## Status

- In flight: none. The M1 branch completes its task.
- Verified 2026-12-17T17:18:29Z: `npm run typecheck`, `lint`, `format:check`, `lint:md`,
  `test` (unit), `test:e2e` (Playwright), `build`, and `npm audit` pass locally.
- The manually triggered CI workflow, with the e2e steps, passed on GitHub for
  this branch (see CHANGELOG).
- `AUTO_CI` is unset, so CI runs only when started manually.

## Resume here

Start milestone M2 (filters) after M1 is merged:

```bash
git switch main && git pull
git switch -c feat/m2-filters
npm ci && npx playwright install chromium
```

Then follow `ENGINEERING.md` section 10.3, row M2, and resolve H-10 first.

## In progress

None.

## Outstanding work

| ID | Item | Reason | Acceptance | Owner | Blocked by |
| --- | --- | --- | --- | --- | --- |
| H-2 | M2 to M6 per ENGINEERING.md section 10.3 | Deliver the product | REQ IDs listed per milestone | Byron Jones with Claude | M1 merge |
| H-4 | Spike: confirm the Anthropic request needs no browser-access header from the service worker | ENGINEERING.md section 3.6 | Result recorded in section 3.6 | Byron Jones with Claude | M3 |
| H-9 | Confirm on a real private repository, signed in, that the service worker's `.diff` fetch works (session cookie to github.com, then the redirect to patch-diff.githubusercontent.com) | The e2e run proves it only against a local stand-in (section 11.1.1) | Dialog loads the diff of a private PR; result noted in D-1 | Byron Jones | none |
| H-10 | Define how hidden blocks are shown inside a section's context lines, and correct section 5.8 (it says the section spans lines 3 to 10, which is wrong once block A is hidden) | M2 hides blocks that can sit next to a visible one | Rule written in section 5.3 or 4.2, example and test agree | Byron Jones with Claude | none |
| H-11 | Check the button anchors `.pr-review-tools` and `.gh-header-actions` on real GitHub pages | Selectors are from memory; the fixed-position fallback covers a miss | Button sits in the PR header on both views, or the selectors are corrected | Byron Jones | none |

## Decisions needed

- Enable automatic CI? Options: keep manual (current, per `githubactions.md`), or
  set the repository variable `AUTO_CI` to `true`. Recommendation: enable it
  now that the CI run on this branch is green.

## Known issues, risks, and unverified areas

- The extension has been exercised only against a local stand-in for GitHub (H-9, H-11).
- Context lines are fixed at 3 until the settings page exists (M3).
- The classifier's hide rate on real PRs is unmeasured (ENGINEERING.md 11.2).
- TypeScript is pinned to 6.0.3 because `typescript-eslint` does not yet support 7.x.
- The `katex` override in `package.json` can be dropped once `markdownlint-cli2`
  ships a fixed dependency.

## Environment and access notes

- Work GitHub account: `ByronJones-Elsevier`; use `ghx`, never read tokens.
- The Claude Code sandbox blocks writes to `.git` and the npm registry; git
  write commands and `npm install` run outside it, per command, with approval.
- The e2e browser needs `--no-proxy-server` on a machine with a system or
  corporate proxy (section 11.1.1).

## Cleanup debt

None.
