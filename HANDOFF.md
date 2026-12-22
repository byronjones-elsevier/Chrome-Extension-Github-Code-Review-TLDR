# HANDOFF

Outstanding work only. Last updated: 2026-12-22T02:00:00Z

## Status

- In flight: none. The M6 branch completes its task.
- Verified 2026-12-17T23:59:00Z: `make check`, `make test/package`, `make test/e2e`, `make build`, and `npm audit` pass locally.
- `AUTO_CI` is `true` (repository variable), so CI runs on every push and pull request as well as on demand. The first automatic run passed on GitHub, and so did the first release run.

## Resume here

Account sign-in (OIDC) is closed and not on the roadmap: the owner accepted D-19 (the user supplies an API key); reopen it only if a vendor starts offering extension-eligible sign-in. Pick H-15 (confirm explanations against real providers) by following `docs/real-provider-checklist.md` on the owner's other computer. Version 0.2.0 is released (it adds the Chrome built-in model, priority ranking, and the language choice; the release workflow published the zip, checksum, and SBOM, which were downloaded and checked); it has been tested only with a local model and the built-in model. A later release needs `package.json` and `src/manifest.json` bumped and a matching `v` tag pushed.

## In progress

None.

## Outstanding work

| ID | Item | Reason | Acceptance | Owner | Blocked by |
| --- | --- | --- | --- | --- | --- |
| H-4 | Confirm with a real Anthropic key that "Test connection" succeeds without the `anthropic-dangerous-direct-browser-access` header | The adapter omits it (ENGINEERING.md 3.6); only a real API call can confirm | Test connection succeeds on a real key; result recorded in section 3.6, or the header added with a test | Byron Jones | none |
| H-15 | Confirm explanations against Anthropic (`tool_choice`). OpenAI is confirmed: Test connection and explanations work with `gpt-6-luna` and Test connection with `gpt-4o-mini` (2026-12-21) | OpenAI is done; no real Anthropic call has been made yet | One real Anthropic run; any schema rejection fixed and recorded in section 3.6 | Byron Jones | none |
| H-20 | Confirm GitLab on a real merge request: the "Use on GitLab" prompt, the button placement, the title, the description, the `.diff` fetch with a signed-in session, and a file link | Only a fake GitLab site was exercised; the page selectors are the long-standing ones, not confirmed (D-20) | On `gitlab.com/ByronScottJones/test-for-pr/-/merge_requests/1`: the button shows in the changes-tab toolbar, or in the reaction row on the overview tab, the dialog lists sections, the title reads right, and the result is recorded in D-20 or the selectors are fixed with the real markup; also, "Stop using on GitLab" removes the button and dialog from a GitLab tab that is already open (automation cannot revoke a permission) | Byron Jones | none |

## Decisions needed

Bitbucket Cloud (D-20, F3) waits for a check on a private Bitbucket workspace (run `docs/bitbucket-check.js` in the browser console on a pull request page, and optionally on a public one; it prints only status codes and kinds): can a logged-in session read a pull request's diff, either from the web app's own address or from `api.bitbucket.org`? The result picks between that, public repositories only, and a stored access token.

## Known issues, risks, and unverified areas

- The Chrome built-in model: only its quality is unchecked. It was verified on 2026-12-21 that a content script reaches `LanguageModel`, Test connection downloads the model, and a pull request explains, so no offscreen fallback is needed. Still to judge on real pull requests: how well a small model follows the JSON schema, how it handles large sections (context window), and the English-only output.
- Priority ranking was confirmed by the owner with a local Gemma model and Chrome's built-in model (both return ratings). Each request rates only its own file's sections; the second pass (overview and joint ratings) corrects that across files, but it has only been exercised with the fake provider, so try it with a real model.
- The CodeQL workflow has never uploaded results. Code scanning is disabled in the owner's environment, so the workflow runs only by hand until the repository variable `CODEQL` is set to `true` (after enabling code scanning; a private repository needs GitHub Code Security). Then run it once from the Actions tab and read the log.
- The company does not grant API keys to user accounts, so H-4 and H-15 (real Anthropic and OpenAI calls) are to be run on the owner's other computer with a personal account, following `docs/real-provider-checklist.md`; record the results here. Local models were verified once (Gemma 4 E2B instruction-tuned); Ollama, LM Studio, and llama.cpp specifically are not each confirmed.
- The pull request description was confirmed on a real pull request: with "Include the pull request description" on, the dialog's context box shows it. The title selector (`data-component="PH_Title"`, with the tab-title fallback) has not been confirmed separately; if the dialog header ever shows "pull request N", send the header markup.
- The owner confirmed the production build on a private repository (button, diff load) and the Conversation view placement (first in the page-header actions row, left of Preview). In GitHub's classic UI the button sits beside "Review changes"; on the Files changed view of the new experience it sits beside the Diff settings gear, which is covered by an automated test against a mock only and has not been confirmed on the real page.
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
