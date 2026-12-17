# HANDOFF

Outstanding work only. Last updated: 2026-12-17T16:14:39Z

## Status

- In flight: none. The M0 scaffold branch completes its task.
- Verified 2026-12-17T16:14:39Z: `npm run typecheck`, `lint`, `format:check`, `test` (17 tests),
  `build`, `package`, and `npm audit --omit=dev` (0 vulnerabilities) pass locally.
- The CI workflow has not run on GitHub yet; `AUTO_CI` is unset, so it runs only
  when started manually (Actions, then CI, then Run workflow).

## Resume here

Start milestone M1 on a new branch after M0 is merged:

```bash
git switch main && git pull
git switch -c feat/m1-page-and-diff
npm ci
```

Then follow `ENGINEERING.md` section 10.3, row M1.

## In progress

None.

## Outstanding work

| ID | Item | Reason | Acceptance | Owner | Blocked by |
| --- | --- | --- | --- | --- | --- |
| H-2 | M1 to M6 per ENGINEERING.md section 10.3 | Deliver the product | REQ IDs listed per milestone | Byron Jones with Claude | M0 merge |
| H-4 | Spike: confirm the Anthropic request needs no browser-access header from the service worker | ENGINEERING.md section 3.6 | Result recorded in section 3.6 | Byron Jones with Claude | M3 |
| H-6 | Add extension icons (16, 32, 48, 128) and reference them in the manifest and spec section 3.4 | Chrome shows a default puzzle icon without them | Icons present; manifest block and spec updated together | Byron Jones | none |
| H-7 | Run the manually triggered CI workflow once and fix anything that differs from local | Never run on GitHub | Green run recorded in CHANGELOG | Byron Jones with Claude | M0 merge |
| H-8 | Resolve or accept the low-severity audit findings in dev dependencies (katex, markdownlint, markdownlint-cli2, micromark-extension-math) | `npm audit` reports 4 low severity | Fixed, or accepted with owner, rationale, and expiry (`security.md`) | Byron Jones with Claude | none |

## Decisions needed

- Enable automatic CI? Options: keep manual (current, per `githubactions.md`), or
  set the repository variable `AUTO_CI` to `true`. Recommendation: enable it once
  H-7 passes.

## Known issues, risks, and unverified areas

- The classifier's hide rate on real PRs is unmeasured (ENGINEERING.md 11.2).
- The `.diff` endpoint's behavior on very large PRs is untested.
- The built extension has not been loaded in Chrome yet; only build output was
  inspected (`content.js` is intentionally empty until M1).
- TypeScript is pinned to 6.0.3 because `typescript-eslint` does not yet support 7.x.

## Environment and access notes

- Work GitHub account: `ByronJones-Elsevier`; use `ghx`, never read tokens.
- The Claude Code sandbox blocks writes to `.git` and the npm registry; git
  write commands and `npm install` run outside it, per command, with approval.

## Cleanup debt

None.
