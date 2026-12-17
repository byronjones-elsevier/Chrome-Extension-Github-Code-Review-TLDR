# HANDOFF

Outstanding work only. Last updated: 2026-12-17T16:04:33Z

## Status

- In flight: none. The documentation branch completes its task.
- Code, build, test, and CI: none exist yet. Nothing to verify.
- Markdown lint was not run on the documents (package registry unreachable in
  the sandbox) as of 2026-12-17T16:04:33Z.

## Resume here

Start milestone M0 code scaffold on a new branch `feat/m0-scaffold`:

```bash
git switch main && git pull
git switch -c feat/m0-scaffold
```

Then follow `ENGINEERING.md` sections 9 and 10.

## In progress

None.

## Outstanding work

| ID | Item | Reason | Acceptance | Owner | Blocked by |
| --- | --- | --- | --- | --- | --- |
| H-1 | M0 code scaffold: TypeScript, Vite, eslint, prettier, vitest, CI, exact dependency pins | Foundation | CI green on an empty extension that loads; versions recorded in ENGINEERING.md section 9 | Byron Jones with Claude | none |
| H-2 | M1 to M6 per ENGINEERING.md section 10.3 | Deliver the product | REQ IDs listed per milestone | Byron Jones with Claude | H-1 |
| H-3 | Run markdownlint on all documents and fix findings | Not run so far | `npx --yes markdownlint-cli2 '**/*.md' '#node_modules/**' '#.git/**'` passes | Byron Jones with Claude | Network access to npm |
| H-4 | Spike: confirm the Anthropic request needs no browser-access header from the service worker | ENGINEERING.md section 3.6 | Result recorded in section 3.6 | Byron Jones with Claude | M3 |
| H-5 | Add the changelog status command and the test that entries hold no git facts | coding.md requirement | Command and test exist | Byron Jones with Claude | H-1 |

## Decisions needed

None.

## Known issues, risks, and unverified areas

- Dependency versions are not yet pinned or verified.
- The classifier's hide rate on real PRs is unmeasured (ENGINEERING.md 11.2).
- The `.diff` endpoint's behavior on very large PRs is untested.

## Environment and access notes

- Work GitHub account: `ByronJones-Elsevier`; use `ghx`, never read tokens.
- The Claude Code sandbox blocks writes to `.git`; git write commands run
  outside the sandbox per command with approval.
- Corporate TLS-inspecting proxy may block npm from the sandbox.

## Cleanup debt

None.
