# HANDOFF

Outstanding work only. Last updated: 2026-12-17T23:00:00Z

## Status

- In flight: none. The M4 branch completes its task.
- Verified 2026-12-17T21:52:26Z: `npm run typecheck`, `lint`, `format:check`, `lint:md`,
  `test` (unit), `test:e2e` (Playwright), `build`, and `npm audit` pass locally.
- `AUTO_CI` is unset, so CI runs only when started manually.

## Resume here

Start milestone M5 (consent prompt, payload preview, hardening, accessibility pass) after M4 is merged:

```bash
git switch main && git pull
git switch -c feat/m5-consent-hardening
npm ci && npx playwright install chromium
```

Then follow `ENGINEERING.md` section 10.3, row M5 and H-13. Redaction and
excludes already ship (moved up into M4); the worker currently sends code only
when Privacy is "Always allow".

## In progress

None.

## Outstanding work

| ID | Item | Reason | Acceptance | Owner | Blocked by |
| --- | --- | --- | --- | --- | --- |
| H-2 | M5 and M6 per ENGINEERING.md section 10.3 | Deliver the product | REQ IDs listed per milestone | Byron Jones with Claude | M4 merge |
| H-4 | Confirm with a real Anthropic key that "Test connection" succeeds without the `anthropic-dangerous-direct-browser-access` header | The adapter omits it (ENGINEERING.md 3.6); only a real API call can confirm | Test connection succeeds on a real key; result recorded in section 3.6, or the header added with a test | Byron Jones | none |
| H-12 | Add account sign-in (OIDC/OAuth) as an alternative to a stored API key for Anthropic and OpenAI, so no long-lived secret is stored | The owner wants no permanent secrets on the device. Earlier notes said neither API accepts an end-user login; the owner supplied the vendors' own sign-in docs, which must be read first and may change that | Docs read and a design recorded (flow, redirect handling in an MV3 extension, token storage and refresh, scopes, which plans qualify), requirement IDs, then a milestone. Docs: support.claude.com articles 19079089 and 19079163; developers.openai.com cookbook article "sign-in-with-chatgpt" and developers.openai.com/siwc/quickstart | Byron Jones with Claude | none |
| H-13 | Consent is not yet asked per repository: code is sent only when Privacy is "Always allow"; "Ask" blocks with a message. Add the prompt, "Send once", "Always for this repo", and "Preview payload" | REQ-SEC-1, section 7.2 are milestone M5 | Prompt and preview in the dialog, `repoConsent` stored and enforced by the worker, tests | Byron Jones with Claude | none |
| H-14 | The pull request description is never sent: the setting `includePrDescription` exists but nothing reads the description from the page | Only the title is available to the content script in M4 | Description read from the page or the GitHub API, truncated, redacted, and sent only when enabled; or the setting removed | Byron Jones with Claude | none |
| H-16 | The Makefile has no `clean`, `distclean`, or `purge` targets | They need recursive deletion, which the agent's rules deny, so the owner must decide: add them by hand, or allow the deletion for these lines | Targets added per `agents/makefile.md` section 11 | Byron Jones | none |
| H-17 | CI does not call the Makefile; `.github/workflows/ci.yml` runs npm scripts directly | `agents/makefile.md` wants CI to call `make ci/*`; it cannot be tested locally | Workflow calls `make ci/all` (or the `ci/*` steps), run once manually and green | Byron Jones with Claude | none |
| H-15 | Confirm explanations against real providers (Anthropic `tool_choice`, OpenAI `json_schema` strict with this schema) | Only a local fake provider was exercised | One real run on each provider; any schema rejection fixed and recorded in section 3.6 | Byron Jones | none |
| H-11 | Find the header container for the Conversation view in GitHub's new experience. The Files changed view is handled (beside the Diff settings gear); the Conversation view still uses the fixed bottom-right fallback | The button should sit in the header there too | Selector added with a note on the UI and view it targets; fixed fallback still covers a miss. Needs the container's tag, class, and `data-*` names from the new-experience Conversation page | Byron Jones | none |

## Decisions needed

- Enable automatic CI? Options: keep manual (current, per `githubactions.md`), or
  set the repository variable `AUTO_CI` to `true`. Recommendation: enable it
  now that the CI run on this branch is green.

## Known issues, risks, and unverified areas

- The owner confirmed the production build on a private repository (button, diff load). In GitHub's classic UI the button sits beside "Review changes"; in the new experience it sits beside the Diff settings gear on the Files changed view, which is covered by an automated test against a mock of that markup only; the owner supplied the markup and has not yet confirmed the placement on the real page (H-11).
- The options page keeps no unsaved edits across actions that redraw it (testing a provider while the settings form has unsaved changes discards them).
- The permission prompt for a provider origin (`chrome.permissions.request`) cannot be driven by Playwright; the e2e build pre-grants local origins, so the real prompt is untested by automation. Please check it once with a real provider.
- The hide rate and the false-hide rate of the filters on real pull requests are unmeasured; the lexer sees one block, not the whole file (ENGINEERING.md 5.2 limits, 11.2).
- The "Moved code" list and the all-changes view are covered by unit tests and one end-to-end test; the move list has no end-to-end test.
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
