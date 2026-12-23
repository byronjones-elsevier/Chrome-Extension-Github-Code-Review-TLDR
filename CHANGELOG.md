# CHANGELOG

Newest first. Git facts (pull request, merge time, commit ids) are read from git
and are not recorded here.

## Entries

---

### docs/handoff-session: the handoff at the end of the session

- Branch: `docs/handoff-session`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-23T09:40:00Z
- What it did:
  - Brought `HANDOFF.md` up to date: the verified state, a note to run the whole-repository lint and the package test before pushing, the GitLab placement and gap criteria in H-20, a new item H-21 for the GitLab rate-limit report, and notes on the confirmed GitLab anchors and the unrun Bitbucket script.
- Verification: markdown lint and format pass. No code changed.

---

### fix/button-spacing-leading: gaps on both sides of a button that leads a row

- Branch: `fix/button-spacing-leading`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T08:00:00Z
- What it did:
  - On the GitHub files page the button is the first item in the review tools row, so the control it touched is outside that row, and the earlier gap (only for a button placed right after a sibling) did not apply. Every placement in a page anchor now has an 8 pixel left margin, and a button that leads a row also has an 8 pixel right margin. The fixed corner is unchanged.
  - CI lints the whole repository, which showed that the Bitbucket check script in `docs` used browser globals the lint rules did not know. The lint configuration now treats `docs/**/*.js` as browser code.
- Verification: type check, `npm run lint` over the whole repository, format, unit and e2e tests pass.
- Notes: local checks had linted only `src` and `tests`; use `npm run lint` before pushing.

### docs/bitbucket-check: the Bitbucket diff-access check script

- Branch: `docs/bitbucket-check`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T07:00:00Z
- What it did:
  - Added `docs/bitbucket-check.js`, a console script the owner runs on a private Bitbucket pull request page. It makes read-only requests to six candidate diff addresses and prints status, content type, size and kind of reply, then a verdict: (a) the session works, (b) public repositories only, or (c) a stored token is needed.
  - It reads no cookies, tokens or storage, replaces workspace, repository and commit names with placeholders, and prints no diff text.
- Verification: syntax check and formatting pass. The script was not run against Bitbucket from here.
- Notes: the web-app addresses are best guesses from how the site is known to work, which is why the script probes several. The result decides the design of Bitbucket support (D-20, F3).

---

### fix/button-spacing: a gap between the button and the control on its left

- Branch: `fix/button-spacing`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T06:00:00Z
- What it did:
  - On the GitHub files page the button is placed before the diff settings control, directly after another button, and touched it. A button placed that way now has an 8 pixel left margin. Other placements are unchanged.
- Verification: type check, lint, unit and e2e tests pass.

---

### feat/button-icon: the extension icon on the page button

- Branch: `feat/button-icon`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T05:00:00Z
- What it did:
  - The TL;DR button on GitHub and GitLab pages shows the extension icon at 16 pixels, left of the text.
  - The icon is drawn inline as SVG shapes built with DOM calls, so the manifest needs no web-accessible resources and the page can read no extension file. It is hidden from screen readers; the button keeps its label.
  - The magnifier is white, since the button is green and the blue one would not show.
- Verification: type check, lint, unit and e2e tests pass.
- Notes: `assets/icon.svg` stays the source for the PNG icons; the inline copy is a recolored version of it.

---

### fix/gitlab-anchor: place the button in GitLab's toolbar or reaction row

- Branch: `fix/gitlab-anchor`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T04:00:00Z
- What it did:
  - On a real GitLab merge request the header actions row was not found, so the button sat at the fixed corner. The toolbar of the changes tab (the row holding "Expand all files") and the reaction row under the description (`.js-noteable-awards .awards`), whose markup the owner supplied, are now anchors.
  - The fake GitLab page for a nested group has no header row and has a reaction row, so the e2e test covers this placement.
- Verification: type check, lint, unit and e2e tests pass.
- Notes: on the overview tab the button is below the description; on the changes tab it leads the toolbar.

---

### fix/package-test-permissions: the package test expects the `scripting` permission

- Branch: `fix/package-test-permissions`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T03:00:00Z
- What it did:
  - CI on `main` failed after the GitLab change: the package test, which runs only on the built zip, still expected the permissions to be exactly `storage`. The GitLab milestone added `scripting`, so it now expects `storage` and `scripting`.
  - The test still requires that the shipped zip holds no local origins and that GitLab is not an install-time host permission.
- Verification: `make test/package` passes (2 tests, including loading the zip on a fresh profile).
- Notes: the local `make test/e2e` run does not include the package test, which is why the earlier checks missed it. Run `make test/package` for any change to the manifest.

---

### feat/gitlab: GitLab merge requests (F2 of D-20)

- Branch: `feat/gitlab`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T02:00:00Z
- What it did:
  - The extension works on gitlab.com merge requests: the TL;DR button, the focused diff, explanations, the overview, and export. The worker fetches the merge request's `.diff` with the user's session; a redirect to the sign-in page gives the usual "Sign in to GitLab" message.
  - Nested groups work (`group/sub/project`). The consent id is `gitlab.com/<path>`, so a GitLab project never shares a decision with a GitHub repository.
  - GitLab is an optional permission: settings has "Other sites" with "Use on GitLab" and "Stop using on GitLab". The worker registers the content script while the permission is held and removes it when it is not (new `scripting` permission, no install warning), so updating does not disable the extension.
  - File links use the SHA-1 of the path on the `/diffs` page. Diff error messages name the site.
  - Page code is now per site: anchors, title, and description readers.
  - Review fixes: revoking GitLab now also affects pages that are already open. The worker checks the site's permission on every page message, diff request, and explain request (new `site_not_allowed` error), pages on an optional site keep a port so the worker can tell them to remove their button and dialog when the permission is removed, and permission syncs run one at a time so a late older sync cannot undo a newer one.
- Spec and docs: ENGINEERING.md D-20 (owner's answers, GitLab as built, F2), the manifest sample, non-goals; README step for GitLab; HANDOFF (H-20, Bitbucket check).
- Verification: unit tests for the GitLab routes, addresses, hash, the registration sync (including the race), the permission gates, the revocation port, and site names; e2e tests on a fake GitLab for the button, nested groups, links, the signed-out message, and an explained merge request. Typecheck, lint, unit and e2e tests pass.
- Notes: the GitLab page selectors are the long-standing ones and are not confirmed on a real page (H-20); the button falls back to a fixed corner position. The prompt for the permission cannot be driven by automation. The dialog still says "pull request" for a merge request.

---

### refactor/forge-interface: a Forge interface, with GitHub as the only forge

- Branch: `refactor/forge-interface`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T01:00:00Z
- What it did:
  - Milestone F1 of D-20. The site-specific parts that were spread over the page, loader, description reader, diff fetcher, and message checks (route parsing, the diff, files and description addresses, the sign-in path test, the consent id, and which pages the worker serves) are now one `Forge` per site in `src/shared/forges/`, and GitHub is the only one.
  - A route now carries its `forge`, and the diff request names it; a request with a missing or unknown forge is ignored by the worker.
  - The consent id stays `owner/repo` for GitHub, so saved decisions still apply, and the message check accepts ids of one or more segments, ready for nested GitLab projects.
  - Behavior is unchanged.
- Spec and docs: ENGINEERING.md D-20 (the F1 status).
- Verification: unit tests for the registry, the addresses, the consent id, lookalike hosts, and the widened id check. Typecheck, lint, unit and e2e tests pass.
- Notes: left for F2 because a second site is needed to shape them: the page anchors, the title and description readers, the nested owner paths, and the site-neutral names of the diff errors ("github_*").

---

### docs/forge-support-design: design for GitLab and Bitbucket Cloud

- Branch: `docs/forge-support-design`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-22T00:10:00Z
- What it did:
  - The owner asked for GitLab and Bitbucket support, which reverses the earlier "github.com only" choice. Added decision D-20 with the design: a `Forge` interface with GitHub as the first implementation, nested project paths, consent ids that cannot collide across sites, GitLab and Bitbucket Cloud routes and diff addresses, optional host permissions with dynamic content-script registration so an update does not disable the extension, and the milestones F1 to F3.
  - Named the main risk: Bitbucket Cloud's documented diff API needs an Authorization header, so a logged-in page session may not be enough for private repositories. Bitbucket is not to ship until a spike confirms a way.
  - Updated the non-goals and D-14 to point at D-20, and listed four open questions for the owner in HANDOFF.
- Spec and docs: ENGINEERING.md 1.3, D-14, D-20; HANDOFF.
- Verification: markdownlint, Prettier and the changelog test pass. No code changed.
- Notes: nothing is built. The design assumes cloud hosts first; the owner's answers may change the order and scope.

---

### feat/builtin-section-cap: fewer sections per request for the built-in model

- Branch: `feat/builtin-section-cap`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T23:40:00Z
- What it did:
  - New limit "Sections per request (built-in AI)" (`limits.builtinSectionsPerRequest`, default 2, 1 to 20). A request for the built-in model asks about at most that many sections, so a small on-device model answers fewer at a time. Other providers are unchanged.
  - Before this, the built-in model's 1024-token output budget allowed four sections per request.
- Spec and docs: ENGINEERING.md section 3.3 and the settings sample; README built-in model section.
- Verification: a unit test of the batching with and without the cap, and the settings default test. Typecheck, lint, unit and e2e tests pass.
- Notes: the default of 2 is a guess; try 1 to 4 on a large pull request and keep the value that gives the best summaries.

---

### feat/export-markdown: copy the explanations as Markdown

- Branch: `feat/export-markdown`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T23:00:00Z
- What it did:
  - A "Copy as Markdown" button in the dialog toolbar, shown once any section is explained, copies the title, the overview, and each explained section (path, lines, category, priority and reason, summary) in the order shown.
  - It contains no code. Model text is written so it cannot become HTML when pasted; code spans are kept.
  - The result is announced in the status line and the activity log. The clipboard is written from the click, with a select-and-copy fallback.
- Spec and docs: ENGINEERING.md REQ-UI-12; README usage steps.
- Verification: unit tests for the Markdown (order, escaping, empty cases); an e2e test that clicks the button and reads the clipboard. Typecheck, lint, unit and e2e tests pass.
- Notes: the clipboard fallback is not covered by a test.

---

### feat/synthesis-pass: pull request overview and cross-file ranking

- Branch: `feat/synthesis-pass`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T22:00:00Z
- What it did:
  - After the sections are explained, one more request, the second pass, sends only the finished summaries (path, category, first-pass priority, summary), never the code, and asks for a short overview of the pull request.
  - With ranking on, the same request rates every section against the others and gives a one-sentence reason for each, so ratings are no longer approximate across files. The dialog shows "Why this priority: ..." under each section and re-sorts.
  - The overview shows in an "Overview" region above the sections. The result is cached; a failure keeps the first-pass results and is logged.
  - New setting "Write a pull request overview" (`explain.overview`, on by default). The estimate before sending mentions the extra request. When sending is not yet allowed, only a cached overview is shown.
  - Works with the worker providers and with Chrome's built-in model.
- Spec and docs: ENGINEERING.md REQ-AI-10, REQ-UI-11, section 4.3 and the settings sample; README usage steps; HANDOFF risk note.
- Verification: unit tests for the schema, prompt, cache, failure and cache-only cases and the worker schema choice; e2e tests for the overview with ratings, reasons, re-sorting and cache reuse, and for the setting off. Typecheck, lint, unit and e2e tests pass.
- Notes: only exercised with the fake provider so far. Review the quality of the overview and of the joint ratings with a real model.

---

### feat/dialog-error-details: request and reply details in the dialog's activity log

- Branch: `feat/dialog-error-details`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T21:00:00Z
- What it did:
  - New setting "Show request and reply details for failed explanations" (`explain.errorDetails`, off by default). When on, the worker keeps the call and reply of a failed explanation request, and the dialog adds a line "Request failed: ..." with a collapsed "Show request and response" panel to the activity log.
  - The key is hidden. A request body over 8000 characters is cut with a note, since explanation requests carry code.
  - With the setting off, nothing changes: explanation errors still carry no call or reply to the page.
  - Activity log lines that carry details are never dropped as repeats.
- Spec and docs: ENGINEERING.md REQ-PROV-8 and the settings sample; the README usage steps.
- Verification: unit tests for the worker with the setting on and off, the orchestrator event, the log entry, and the body cut; an e2e test that checks no panel with the setting off and the panel with the key hidden with it on. Typecheck, lint, 379 unit tests and 48 e2e tests pass.
- Notes: the panel shows the first failed request's call per failure; a repair retry that fails shows only its final failure.

---

### docs/openai-confirmed: record the real OpenAI results

- Branch: `docs/openai-confirmed`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T20:30:00Z
- What it did: the owner confirmed against real OpenAI that Test connection works with `gpt-4o-mini` and that Test connection and explanations work with `gpt-6-luna`, after the quota message, the newer-model parameter retries, and the request and reply panel. HANDOFF H-15 now waits only on a real Anthropic run (H-4 is unchanged).
- Notes: the owner ran this with their own OpenAI credit. No code changed.

---

### feat/error-details: show the request and reply when Test connection fails

- Branch: `feat/error-details`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T20:10:00Z
- What it did:
  - `gpt-6-luna` still failed Test connection with a 400 and the generic message, so the owner asked to see the full call and reply.
  - A failed Test connection (and a failed structured-output check) now has a collapsed "Show request and response" panel with the method, URL, headers, body, status, and the first 4000 characters of the reply. With no reply it says so.
  - The key is hidden in the headers and anywhere it appears in the text.
  - The worker captures the text for Test connection only, so explanation errors that reach pages never carry it.
- Spec and docs: ENGINEERING.md REQ-PROV-8.
- Verification: unit tests for the text, key hiding, the network case, and that it is off by default; an e2e check on the rejected-key test. Typecheck, lint, unit and e2e tests pass.
- Notes: the dialog's Activity log still shows the short messages only. Say if the same panel should appear there, behind a setting, since explanation requests carry code.

---

### fix/openai-new-model-params: support newer OpenAI models

- Branch: `fix/openai-new-model-params`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T19:30:00Z
- What it did:
  - With credit added, Test connection against OpenAI using the model `gpt-6-luna` failed with a 400 ("check the model name and base URL") while `gpt-4o-mini` worked. Newer models refuse `max_tokens` and a non-default `temperature`, which the extension always sent.
  - The OpenAI-compatible adapter now retries a 400 or 422 that names `max_tokens` with `max_completion_tokens`, and one that names `temperature` without it. Each step is taken once and remembered per provider for the session, like the response format.
  - A 400 that names neither is not retried.
- Spec and docs: ENGINEERING.md section 3.6.
- Verification: unit tests for both retries and the memory, and for a 400 that is not retried. Typecheck, lint, and unit tests pass.
- Notes: not confirmed against `gpt-6-luna` itself. Reasoning models count hidden reasoning tokens against the output limit, so a small "max output tokens" can still end in "Explanation unavailable"; raise it in the provider settings if that appears.

---

### fix/quota-error: tell "out of credit" apart from a rate limit

- Branch: `fix/quota-error`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T18:40:00Z
- What it did:
  - Test connection against OpenAI said "rate limiting requests". OpenAI answers an account with no credit or a spent limit with HTTP 429 and the code `insufficient_quota`, which the extension treated as a rate limit.
  - A 400, 402, or 429 whose body names an exhausted quota (`insufficient_quota`, "exceeded your current quota", "credit balance is too low", `billing_hard_limit`) now maps to a new `quota` error: "{name} says the account is out of credit or over its spending limit. Check the plan and billing at the provider, then try again." It is not retried and stops the run. The body is only searched, never shown.
  - A plain 429 stays a rate limit.
- Spec and docs: ENGINEERING.md section 8 and the error code list; the real-provider checklist.
- Verification: unit tests for the three quota shapes and for a plain 429. Typecheck, lint, and 371 unit tests pass.
- Notes: not confirmed against a real OpenAI account; if the account does have credit, the message will still say rate limit and the cause is elsewhere.

---

### docs/real-provider-checklist: real-provider test steps, and OIDC off the roadmap

- Branch: `docs/real-provider-checklist`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T18:00:00Z
- What it did:
  - A new `docs/real-provider-checklist.md` gives the steps to run H-4 and H-15 on the owner's other computer with a personal account: Anthropic and OpenAI Test connection, explanations, cache, ranking, and language, with the expected messages and a results table.
  - The README, HANDOFF, and ENGINEERING.md D-19 now say plainly that account sign-in (OIDC) is not on the roadmap and name what would reopen it.
- Spec and docs: README; HANDOFF; ENGINEERING.md D-19; the new checklist.
- Verification: markdownlint and Prettier pass.
- Notes: the checklist has not been run.

---

### docs/release-v020: record the v0.2.0 release and the README screenshot

- Branch: `docs/release-v020`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T17:30:00Z
- What it did:
  - The owner pushed the `v0.2.0` tag. The release workflow's build and publish jobs both passed and published the zip, its SHA-256 file, and the SBOM.
  - The published zip was downloaded and checked: the checksum matches, and the manifest reads version 0.2.0 with Chrome 120 as the minimum and only the `storage` permission plus the two GitHub hosts.
  - The owner added a screenshot to the README. A blank line was missing before the next heading, which failed markdownlint (MD022); it is fixed.
- Spec and docs: README; HANDOFF.
- Verification: markdownlint and Prettier pass.
- Notes: the downloaded zip has not been loaded unpacked by the owner. The screenshot shows this repository's own pull request, with no other private code.

---

### release/v0.2.0: prepare version 0.2.0

- Branch: `release/v0.2.0`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T17:00:00Z
- What it did:
  - Version 0.2.0 in `package.json`, the lockfile, and `src/manifest.json`; the manifest sample in ENGINEERING.md; and the supported-versions table in SECURITY.md (only the latest release is supported).
  - Since 0.1.0: the Chrome built-in model provider, review priority ranking, the browser language default and a language selector with a language reminder for small models, PR title and description context in the dialog, an expandable activity log and request progress, the structured-output check in Test connection, the `clean`, `distclean`, and `purge` targets, a CodeQL workflow (opt-in), and cache key fixes.
- Spec and docs: ENGINEERING.md (manifest sample); SECURITY.md; HANDOFF.
- Verification: `make ci/all` and `make test/package` pass locally; the manifest version test passes.
- Notes: the owner pushes the `v0.2.0` tag after this is merged; the release workflow builds and publishes the zip, checksum, and SBOM.

---

### fix/language-e2e-wording: update the language test for the reworded prompt

- Branch: `fix/language-e2e-wording`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T16:30:00Z
- What it did:
  - The language selector test looked for "Write in English", but the language reminder change reworded the prompt to "Write every summary in English". Each branch passed alone; together the end-to-end test failed on main. The test now matches the new wording.
- Spec and docs: none.
- Verification: end-to-end tests pass (47, 2 skipped); Prettier passes.
- Notes: none.

---

### fix/language-reminder: keep small models writing in the chosen language

- Branch: `fix/language-reminder`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T16:10:00Z
- What it did:
  - With Spanish chosen, only some explanations came back in Spanish. The system prompt now says to write every summary in the language even when the code or pull request text is in another, and each user message ends with `Reminder: write every summary in LANGUAGE.`
  - `PROMPT_VERSION` is now "2", so explanations cached under the old prompt are not reused.
- Spec and docs: ENGINEERING.md 4.3.
- Verification: a unit test that the system prompt names the language and the request, and its preview, end with the reminder. Typecheck, lint, 361 unit tests, 46 end-to-end tests pass.
- Notes: not re-run against the real models; please try Spanish again. If a small model still drifts, the next step is a language field in the output schema or a repair pass for replies in the wrong language.

---

### feat/language-choice: explain in the browser language, with a language selector

- Branch: `feat/language-choice`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T15:40:00Z
- What it did:
  - The "Explanation language" setting is now a list. The default, `auto`, uses the browser language (`navigator.language`), resolved to a name in the content script before the request. Other choices are 15 common languages; a value saved earlier stays selectable.
  - The built-in model is asked for the reply language when Chrome lists it (English, Spanish, French, German, Japanese); otherwise it is asked for English and the prompt still names the language.
  - The default changed from "English" to `auto`. An existing saved value is kept. The cache key uses the resolved name, so nothing stale is reused.
- Spec and docs: ENGINEERING.md 3.1, 4.3, REQ-PROV-7; README; HANDOFF (ranking confirmed with real models).
- Verification: unit tests for tag naming, resolution, the built-in codes, and the requested output language; an end-to-end test that the default writes English and a chosen French writes French. Typecheck, lint, 366 unit tests, 47 end-to-end tests pass.
- Notes: output in a language the built-in model does not list may come back in English.

---

### docs/builtin-model-verified: record that the built-in model works

- Branch: `docs/builtin-model-verified`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T15:10:00Z
- What it did:
  - The owner ran the Chrome built-in model in Chrome: Test connection downloaded it and a pull request was explained. The content-script route works, so the offscreen fallback is dropped from HANDOFF.
- Spec and docs: ENGINEERING.md REQ-PROV-7; README; HANDOFF.
- Verification: markdownlint and Prettier pass.
- Notes: output quality on large pull requests is still to be judged.

---

### ci/codeql-opt-in: run CodeQL only when asked for

- Branch: `ci/codeql-opt-in`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T14:50:00Z
- What it did:
  - CodeQL's automatic runs now depend on a repository variable `CODEQL` (was `AUTO_CI`). Code scanning is disabled in the owner's environment, so its upload failed every push. A manual run still works.
- Spec and docs: ENGINEERING.md section 10.2; HANDOFF.
- Verification: the workflow file passes the format check. After merge, the next push should skip the CodeQL job.
- Notes: set `CODEQL` to `true` once code scanning is enabled.

---

### docs/readme-builtin-model: show the Chrome built-in model in the README

- Branch: `docs/readme-builtin-model`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T14:30:00Z
- What it did:
  - The Highlights, the privacy sentence, and troubleshooting now cover the Chrome built-in model; the section already existed.
- Spec and docs: README.
- Verification: markdownlint and Prettier pass.
- Notes: none.

---

### feat/chrome-builtin-model: add Chrome's built-in model as a provider

- Branch: `feat/chrome-builtin-model`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code)
- Written: 2026-12-21T14:30:00Z
- What it did:
  - A new provider kind, `chrome-builtin`, uses Chrome's Prompt API. It has no address, key, permission, or consent step because nothing is sent.
  - The model is called from the content script (explanations) and the options page (Test connection), since Chrome exposes it to windows only. The worker refuses such a provider. Requests run one at a time, in a fresh session that is always destroyed, with the same JSON schema as `responseConstraint`.
  - A request never starts a download; Test connection downloads the model from the click and reports progress.
  - Options page: "Add Chrome built-in model" button; the entry has no Edit, key, or permission controls.
- Spec and docs: ENGINEERING.md REQ-PROV-1, REQ-PROV-7, 3.2; README; HANDOFF.
- Verification: unit tests for the wrapper (availability, no download, cancel, timeout, quota, bad JSON, progress, ranked schema) and the settings rules; end-to-end tests for adding, downloading, and an unsupported device, with a stubbed `LanguageModel`. Typecheck, lint, and unit and end-to-end tests pass.
- Notes: not run against the real model. Whether a content script sees `LanguageModel` is not documented; the HANDOFF names the fallback.

---

### feat/priority-ranking: rank sections by review priority

- Branch: `feat/priority-ranking`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, requester, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T17:00:00Z
- What it did:
  - A new setting, "Rank sections by review priority" (off by default), makes the AI rate each section from 1 to 5. The prompt gives an absolute scale, the request is marked ranked, and the worker sends a second JSON schema with a required `priority`.
  - Each explanation shows "Review priority N/5". The dialog lists sections highest priority first once explanations are in, with ties and unrated sections in page order, and a "Sort by review priority" toggle (`aria-pressed`) switches to page order and back without closing the sections that are open.
  - The priority is cached with the explanation; a ranking run's cache key has its own part, so unranked entries are never reused for it, and a priority is not cached from a run that did not ask for one. An invalid priority drops only the priority.
- Spec and docs: ENGINEERING.md sections 3.1, 4.3, REQ-UI-10; README Use; HANDOFF.
- Verification: unit tests for the schema and prompt, the orchestrator (ranked flag, cached priority, no cross reuse), the worker (ranking schema only on request), and the message schema; end-to-end tests that the dialog sorts by priority, toggles, logs, and shows nothing when off. Typecheck, lint, format check, Markdown lint, and the full suites pass.
- Notes: each request rates only its own file's sections, so ratings are approximate across files. Not seen against a real model; a small local model may omit the rating, in which case those sections sort last.

---

### ci/codeql: add the CodeQL workflow

- Branch: `ci/codeql`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T16:00:00Z
- What it did:
  - A new `codeql.yml` runs CodeQL on the TypeScript source (no build, `security-extended` queries) by hand, and on push, pull request, and a weekly schedule when `AUTO_CI` is `true`, like CI.
  - Both CodeQL actions and checkout are pinned by commit SHA. The workflow reads contents; only its job also has `security-events: write` and `actions: read`.
  - ENGINEERING.md 10.2 describes it.
- Spec and docs: ENGINEERING.md section 10.2; HANDOFF.
- Verification: the file passes the format check. The workflow has not run on GitHub; it needs code scanning enabled, which the owner must do (a private repository needs GitHub Code Security).
- Notes: the first run may report findings or fail to upload if code scanning is off; read its log.

---

### fix/cache-key-version: invalidate cache entries made under the old key rule

- Branch: `fix/cache-key-version`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T15:00:00Z
- What it did:
  - The cache key now always includes a `CACHE_KEY_VERSION` (set to "2"). With no title or description sent, the key used to equal the pre-fix key, so an entry made under an old title could still be reused. Every entry made under the old rule is now missed.
  - ENGINEERING.md 4.5 lists `cacheKeyVersion` in the key and says when to bump it.
  - The title test now removes the title and moves it into the description explicitly, and requests the cached explanation with the same title it was keyed with; a new test seeds an entry under the old key and checks it is not reused.
- Spec and docs: ENGINEERING.md section 4.5; HANDOFF.
- Verification: unit tests including the old-format regression. Typecheck, lint, format check, Markdown lint, and the unit and end-to-end suites pass.
- Notes: found by Copilot's review of the previous fix. One more first run after updating asks the provider again.

---

### fix/cache-key-title: include the sent title in the explanation cache key

- Branch: `fix/cache-key-title`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T14:00:00Z
- What it did:
  - The pull request title goes into every request but was not part of the cache key, so an unchanged diff under a changed title could show an explanation cached for the old title. The key now includes the sent title (redacted) when one is sent.
  - The title and description parts of the key are labelled, so a title and a description with the same text can no longer produce the same key.
  - ENGINEERING.md 4.5 states what the key holds and why.
- Spec and docs: ENGINEERING.md section 4.5; HANDOFF.
- Verification: a unit test that the same sent title and description hit the cache and that a changed title, a removed title, and a title moved into the description each miss. Typecheck, lint, format check, Markdown lint, and the unit and end-to-end suites pass.
- Notes: explanations cached before this change under the old key are not found again, so the first run after updating asks the provider once more; nothing breaks. Found by the owner's Copilot code review of the released code.

---

### docs/release-v010: record the first release

- Branch: `docs/release-v010`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, releaser); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T13:00:00Z
- What it did:
  - The owner pushed the `v0.1.0` tag. The release workflow's build and publish jobs both passed and published the zip, its SHA-256 file, and the SBOM.
  - The published zip was downloaded and checked: the checksum matches, and the manifest reads version 0.1.0 with Chrome 120 as the minimum.
  - HANDOFF records that the release exists and how to cut the next one.
- Spec and docs: HANDOFF.
- Verification: the workflow run and release assets were read back from GitHub; the checksum was verified locally. Docs checks run before commit.
- Notes: the release was tested only with a local model; H-4 and H-15 (real Anthropic and OpenAI calls) remain open.

---

### docs/description-ci-verified: record the description and CI checks

- Branch: `docs/description-ci-verified`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, tester); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T12:00:00Z
- What it did:
  - The owner confirmed on a real pull request that the description appears in the dialog's context box when the setting is on, so the selector risk is closed; the title selector is noted as not confirmed separately.
  - The first automatic CI run on GitHub passed with `make ci/all`.
- Spec and docs: HANDOFF.
- Verification: manual checks by the owner. Docs checks run before commit.
- Notes: none.

---

### feat/pr-context-visible: show the pull request context the dialog sends

- Branch: `feat/pr-context-visible`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T11:00:00Z
- What it did:
  - The dialog gained a "Pull request context sent with each request" disclosure showing the title and description as they are sent (redacted, cut to the limit), or why there is none (turned off, or not found on the page).
  - The activity log records the same facts, with each value shortened to one line, and again whenever a later run in the same dialog finds them changed (each run reloads the settings).
  - The title is now also found in the new experience's page header and from the tab title; the tab-title author suffix is a single username, so a title containing "by" keeps its full text. Before, the dialog header showed "pull request N" there, and that placeholder was sent as the title; now a title that cannot be found is not sent.
- Spec and docs: ENGINEERING.md REQ-UI-9; README Use; HANDOFF (selector risk note).
- Verification: unit tests for the title lookup (classic header, new header, tab title, none) and the log lines; end-to-end tests that the context box and log show the redacted description when enabled and "turned off" when not, and axe with the box open. Typecheck, lint, format check, Markdown lint, and the full suite pass.
- Notes: the new-header title selector (`data-component="PH_Title"`) is a guess from GitHub's design system; the tab-title fallback covers a miss. Neither was seen on the real page.

---

### chore/enable-auto-ci: run CI on every push and pull request

- Branch: `chore/enable-auto-ci`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, approver); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T10:00:00Z
- What it did:
  - On the owner's decision, the repository variable `AUTO_CI` is now `true`, so `ci.yml` runs on every push and pull request as well as on demand. No workflow file changed.
  - HANDOFF no longer lists the decision; ENGINEERING.md 10.2 records the setting and how to undo it.
- Spec and docs: ENGINEERING.md section 10.2; HANDOFF.
- Verification: the variable was read back after it was set. Markdown lint and the format check pass. The first automatic run is this branch's own pull request.
- Notes: the CI workflow has not run on GitHub with `make ci/all` since the Makefile became its entry point, so the first automatic run may fail for reasons that tests here could not show; check its log.

---

### docs/h11-confirmed: record the Conversation placement check

- Branch: `docs/h11-confirmed`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, tester); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T09:00:00Z
- What it did:
  - The owner confirmed on the real Conversation page that the button sits first in the page-header actions row, left of Preview. HANDOFF now lists only the Files changed gear placement as unconfirmed on a real page.
- Spec and docs: HANDOFF.
- Verification: manual check by the owner. Docs checks run before commit.
- Notes: none.

---

### feat/conversation-anchor: place the button in the new Conversation header

- Branch: `feat/conversation-anchor`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T08:00:00Z
- What it did:
  - A new anchor rule finds the new experience's page-header actions row (`data-component="PH_Actions"`) and puts the TL;DR button first in it, before the Preview menu. It comes after the Files changed gear rule, so that view is unchanged, and the fixed fallback still covers a miss.
  - The mock GitHub gained a Conversation header built from the owner's markup, with an end-to-end test of the placement.
  - This closes H-11.
- Spec and docs: ENGINEERING.md REQ-PAGE-2; HANDOFF (H-11 removed, risk note updated).
- Verification: end-to-end test that the button is the first child of the actions row, before the Preview menu, and not the fixed fallback. Typecheck, lint, format check, Markdown lint, unit and end-to-end suites pass.
- Notes: the markup was supplied by the owner and trimmed for the mock; the real page has not been checked after this change.

---

### feat/makefile-clean: add clean, distclean, and purge

- Branch: `feat/makefile-clean`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T07:00:00Z
- What it did:
  - `make clean` removes the build outputs and test reports; `make distclean` also removes `node_modules/` and `.eslintcache`; `make purge` also removes the Playwright browser installed for this project and requires `CONFIRM=yes`, which it checks before touching anything.
  - `scripts/safe-path.sh` runs before every removal and refuses an empty, absolute, `~`, parent-relative, whitespace or glob path, and any path holding a file tracked by git. It deletes nothing itself.
  - This closes H-16: the owner chose to have the targets written with `rm -rf` and not run by the agent.
- Spec and docs: ENGINEERING.md section 10.1; README Develop; HANDOFF (H-16 removed).
- Verification: unit tests run the guard script against unsafe and safe paths and check the dry-run output (`make -n`) of the three targets, including the order of the guard, the confirmation, and the removal. The cleanup targets themselves were never run.
- Notes: the guard resolves nothing through symlinks; a path that is a symlink is removed as a link. `purge` removes the Playwright browser for the installed Playwright version, which other projects on the machine may share.

---

### feat/request-progress: show that a slow model is still working

- Branch: `feat/request-progress`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T06:00:00Z
- What it did:
  - The orchestrator reports each provider request as it starts and ends, repair retries included, even when it fails.
  - While requests are open, the explain bar shows the provider, open and sent request counts, seconds waited, the request timeout, and sections explained so far, refreshed every second. It returns to the section count when nothing is open. Each request sent is also written to the activity log.
  - The request timeout now reaches the page (`limits.requestTimeoutMs` in the page settings).
- Spec and docs: ENGINEERING.md REQ-UI-8; README Local models; HANDOFF.
- Verification: unit tests for the wait text and the request events (start and end order with a repair retry and a failure); an end-to-end test against a fake provider that holds replies for 2.5 s. Typecheck, lint, format check, Markdown lint, and the full suite pass.
- Notes: replies are not streamed, so this shows waiting, not how far the model has got. Not seen against a real slow local model.

---

### feat/format-check-and-log: structured-output check and an activity log

- Branch: `feat/format-check-and-log`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T05:00:00Z
- What it did:
  - "Test connection" now also sends one small structured request (no repository content), from the JSON schema format down the same ladder explanations use, and reports which format the server accepted. Unusable JSON is a warning; the connection still counts as working.
  - `callProvider` reports the format it used, and a provider's remembered format can be cleared so the check always starts fresh.
  - The dialog keeps every status line (estimate, progress, consent outcome, section failures with their mapped messages) in an expandable, scrollable "Activity log" with local times, instead of only the latest line. The estimate shown with the consent prompt is logged too, so it survives a cancel.
  - The format check accepts only the exact probe shape; a reply with an extra property is a warning, as the schema forbids it.
- Spec and docs: ENGINEERING.md REQ-PROV-4 and REQ-UI-7; README Use and Local models; HANDOFF.
- Verification: unit tests for the log model and for the check (accepted format after two refusals, unusable JSON, wrong shape, Anthropic); end-to-end tests for the result text, the log contents, scrolling styles, and axe with the log open. Typecheck, lint, format check, Markdown lint, and the full suite pass.
- Notes: the log holds status text and mapped messages only. The format-check wording was not seen against a real local server by the author.

---

### docs/local-model-verified: record the local model check

- Branch: `docs/local-model-verified`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, tester); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T04:00:00Z
- What it did:
  - The owner ran the built extension against a local Gemma 4 E2B (instruction-tuned) model on a real pull request; the explanation was produced and read correctly.
  - HANDOFF no longer lists local models as untested; README names the verified model.
- Spec and docs: README; HANDOFF.
- Verification: manual test by the owner. Docs checks run before commit.
- Notes: the serving software was not recorded, so each of Ollama, LM Studio, and llama.cpp remains individually unconfirmed.

---

### feat/local-models: make local models work reliably

- Branch: `feat/local-models`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T03:00:00Z
- What it did:
  - The OpenAI-compatible adapter now steps down `json_schema`, then `json_object`, then no `response_format` (schema kept in the prompt) as a server refuses each, on a 400 or 422 that names the format; the step is remembered per provider for the session.
  - Replies wrapped in a code fence, preceded by a `<think>` block, or surrounded by text are accepted: the first JSON object is taken.
  - A 403 or 401 from `localhost`, `127.0.0.1`, or `[::1]` no longer says the key was rejected; it names the likely cause (Ollama's `OLLAMA_ORIGINS=chrome-extension://*`).
  - README gained a "Local models" section (base URLs for Ollama, LM Studio, llama.cpp; context window, timeout, and output-token tips).
- Spec and docs: ENGINEERING.md sections 3.6 and 8; README; HANDOFF.
- Verification: unit tests for the fallback ladder with 400 and 422, the tolerant parse (fence, think block, surrounding text, no JSON), and the local refusal message. Typecheck, lint, format check, Markdown lint, and the full test suite pass. Not exercised: a real local server (the owner will test).
- Notes: the e2e fake provider is unchanged; it already speaks the Anthropic shape.

---

### feat/pr-description: send the pull request description when enabled

- Branch: `feat/pr-description`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T02:00:00Z
- What it did:
  - The setting "Include the pull request description" now works (H-14). The content script reads the rendered description from the Conversation page, or fetches that page with the user's own session from the Files changed view, only when the setting is on. It is cut to 2,000 characters, redacted like the code, fenced as data in the prompt, counted in the size estimate and the cache key, and shown in the consent preview. A missing description sends nothing.
- Spec and docs: ENGINEERING.md sections 3.1 and 5.5; HANDOFF (H-14 done, selector risk added).
- Verification: unit tests for the reader, the cut, redaction, fencing, preview, and the cache key; an end-to-end test that nothing is sent by default and that, when enabled, the description from the PR page is sent redacted. Typecheck, lint, format check, Markdown lint pass. Not exercised: a real GitHub page; the selectors are checked only against a mock.
- Notes: the framing allowance in the prompt budget grew from 300 to 400 characters for the new label and fences.

---

### docs/close-h12: accept D-19 and close account sign-in

- Branch: `docs/close-h12`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T01:00:00Z
- What it did:
  - Recorded the owner's acceptance of D-19 (the user supplies an API key) and removed H-12 and its pending decision from HANDOFF. No code changed.
- Spec and docs: ENGINEERING.md D-19; HANDOFF.
- Verification: documents only; Markdown lint and format checks pass.

---

### feat/oidc-design: research and decision record for account sign-in (H-12)

- Branch: `feat/oidc-design`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-18T00:30:00Z
- What it did:
  - Read the four sign-in documents the owner supplied (plus two OpenAI sub-pages they link) and recorded the findings and a recommendation as ENGINEERING.md D-19. No code changed.
  - Added the alternatives considered (hosted backend, cloud-account credentials, reused tokens) and the decision that the user supplies an API key, stored persistently or session-only; the key field's help text now says a persistent key is readable from the profile folder.
  - Anthropic's sign-in is identity only and cannot call the model with the user's plan. OpenAI's flow is OpenID Connect with PKCE but documents only a `127.0.0.1` loopback redirect, which an extension cannot receive, and does not say whether an extension is eligible.
- Spec and docs: ENGINEERING.md D-19; HANDOFF (H-12 rewritten, decision added).
- Verification: documents only; Markdown lint and format checks pass. The OpenAI endpoint and header details come from pages that were only partly retrieved verbatim and are marked to be confirmed before building.
- Notes: The "Request a client ID" page and Anthropic's "Claude Platform account in a third-party app" article were not read.

---

### feat/m6-packaging: release workflow, fresh-profile install test, CI through the Makefile, and user docs

- Branch: `feat/m6-packaging`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T23:59:00Z
- What it did:
  - Added `.github/workflows/release.yml`: on a `vX.Y.Z` tag (or by hand for an existing tag) it checks the tag against `package.json`, builds once with `make ci/all`, and publishes the zip, checksum, and SBOM as a GitHub release from a separate job that alone has `contents: write`.
  - CI now runs `make ci/all` and uploads `artifacts/` (H-17 done).
  - Added `tests/e2e/package.spec.ts` and `make test/package`: unzip the release zip into a fresh browser profile and check the manifest (version, no local origins, no maps), the service worker, the settings page, and the page button. `ci/package` runs it and `verify-package.sh`.
  - Rewrote `README.md` with install, update, rollback, use, privacy, troubleshooting, and development steps.
- Spec and docs: ENGINEERING.md sections 10.1, 10.2, 10.4; HANDOFF.
- Verification: `make test/package` passes locally (2 tests). Typecheck, lint, format check, and Markdown lint pass. Not run: the two workflows on GitHub (the release workflow publishes, so it needs a tag), and a Chrome Web Store or enterprise install.
- Review fix (Copilot): `ci/package` could run before the Playwright browser was installed; a shared `ci/browsers` target now precedes both `ci/test` and `ci/package`, so each works alone and under parallel make.
- Notes: `download-artifact` is pinned to v7.0.0, by the full commit SHA in `release.yml`, read from the action's public tags.

---

### feat/makefile: Makefile with build, check, release, SBOM, and CI targets

- Branch: `feat/makefile`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T23:00:00Z
- What it did:
  - Added `Makefile` following `agents/makefile.md` (copied into `agents/`, routed from `AGENTS.md`): help, `deps`, `build`, `dev`, `check`, unit and e2e tests, `release/package`, `release/checksums`, `release/verify`, `libs-version`, `sbom`, and `ci/*` targets.
  - Added `scripts/libs-version.sh`, `scripts/sbom.sh`, and `scripts/verify-package.sh`; `scripts/package.mjs` honors `OUT_DIR`; `artifacts/` is ignored.
  - Added `@cyclonedx/cyclonedx-npm` 7.0.1 as a pinned dev dependency.
  - Review fixes (Copilot): `PROJECT_NAME`, `DIST_DIR`, and `E2E_DIR` are fixed (`override`) because the build and package scripts hard-code those names, so a command-line value can no longer make the Makefile report or hash files that were never made; `sbom/install` reinstalls with dev tools when the SBOM tool is missing. Two findings on `agents/makefile.md` (path validation before `rm`, applying `CONFIRM` before cleanup runs) concern the owner's source guide and are left to its source in `~/.agents`; the project copy stays a snapshot.
- Spec and docs: ENGINEERING.md section 10.1; README; HANDOFF (H-16, H-17).
- Verification: `make check`, `libs-version`, `release/verify`, `sbom`, and a failing `guard/env-` run behave as expected. Not run: `ci/*`, `build/e2e`, `deps/browsers`, the e2e `make` path.
- Notes: `clean`, `distclean`, and `purge` were left out because their recursive deletion is denied to the agent (H-16).

---

### feat/m5-consent-hardening: per-repository consent, payload preview, allow-listed logging, and accessibility pass

- Branch: `feat/m5-consent-hardening`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T22:40:04Z
- What it did:
  - Added the consent flow of section 7.2 (REQ-SEC-1): under "Ask" the dialog shows the prompt with the estimate and an expandable "Preview payload" of the exact redacted requests, with "Send once", "Always for this repo", and "Cancel". The service worker enforces it on every `explain` message from a stored decision or a one-time grant in session storage; settings "Never send code" shows "AI explanations are disabled in settings."
  - Added a "Repositories" list on the settings page to review and remove "always" decisions, and the "Excluded from AI" marker (REQ-SEC-3).
  - Added the allow-listed `log` helper (REQ-SEC-8) used by the worker, and static tests that fail on `innerHTML`, `eval`, inline script or handlers, remote script, stray `console`, and animation without reduced-motion support (REQ-SEC-7, REQ-A11Y-6).
  - Accessibility: an error summary at the top of both forms with links to each invalid field (REQ-A11Y-7), focus moved to the consent prompt, and axe scans in light and dark for the dialog with the prompt and for the settings page.
  - Review fixes (Copilot): "Send once" is scoped to one dialog in one tab (tab id plus a random dialog id) and ended on close or disposal independent of the run controller; the approval is bound to the provider endpoint by a fingerprint, and a changed endpoint gets `endpoint_changed`; the prompt warns when redaction is off; the logger takes only fixed event codes and per-field shapes (UUID provider id, HTTP status, duration); a failed consent list shows an error with Try again instead of an empty state; removing a decision no longer promises a prompt under "Always allow"; nested validation paths map to their control; focus stays in the dialog after the prompt is answered; the payload preview is a named region and is open in the axe scan; cached explanations and exclusions show even when sending is disabled; the theme tests set the page color mode before opening; the logging exemption names the helper's exact path.
- Spec and docs: ENGINEERING.md REQ-SEC-1, sections 3.5, 6.3, 7.2, 8, 10.3; HANDOFF (H-13 done).
- Verification: unit tests for consent storage and expiry, the worker's enforcement (ask, repository decision, one-time grant, other repository), the consent messages and their sender checks, the logger, and the static rules; end-to-end tests of the prompt, nothing sent before agreeing, the redacted preview, Cancel, "Send once" ending with the dialog, "Always" being remembered and removable, the settings "never send" message, keyboard operation, axe in light and dark, and the error summary. Typecheck, lint, format check, Markdown lint, build, and `npm audit` pass locally. Not exercised: a real provider (H-15) and a screen reader.
- Notes: Two new end-to-end tests failed because the test changed a setting while the provider save was still redrawing the page, which discarded the change; the test now waits for the save. This is the known redraw limit, not a new defect.

---

### feat/m4-explanations: AI explanations per section with cache, batching, retries, redaction, and excludes

- Branch: `feat/m4-explanations`, base `main`
- Worked on by: Byron Jones, ByronJones-Elsevier (owner, reviewer); Claude Sonnet 5.5 (Claude Code, author)
- Written: 2026-12-17T21:52:26Z
- What it did:
  - Added the explanation pipeline (REQ-AI-1 to 9): prompt with versioned system text and fenced untrusted data, zod output schema with per-item validation, per-file batching under the token budget, bounded concurrency, one repair retry for missing or invalid ids, cancel on close, and an estimate with a confirm step above `confirmAboveTokens`.
  - Added the `llm` port with keep-alive ping and cancel; the worker enforces consent, origin permission, and size, and retries 429 and 5xx with backoff and `Retry-After`.
  - Added the explanation cache in the worker (IndexedDB, LRU, 5,000 entries) with `cacheGet`, `cachePut`, `clearCache`, and a "Clear explanation cache" button. Moved the cache from the page origin to the extension origin so the options page can clear it and page scripts cannot read it.
  - Moved secret redaction and exclude globs up from M5 so no code is sent unprotected; excluded files are never sent and secrets are replaced before sending. Code is sent only when Privacy is "Always allow"; "Ask" blocks until the M5 prompt exists (H-13).
  - The dialog shows each explanation as text (backtick code spans only), labeled "AI-generated by {provider} ({model})" with its category, a progress line, Cancel, Retry failed, and Explain more.
  - Review fixes (Copilot): whole-hunk key redaction; section count per request capped by the output budget; whole-prompt size counted when packing; renamed files excluded when either path matches; title redacted; cache operations serialized; explanations never start from default settings; quoted JSON property names redacted; stale dialog runs rejected; cache key includes provider identity, path, and the text sent; malformed output gets the repair retry; the run stops after a provider-wide failure; cache lookups chunked; hidden-changes view keeps explanations; progress keeps the estimate and Cancel mounted; each run resolves the current provider.
- Spec and docs: ENGINEERING.md sections 3.5, 4.5, 5.5, 5.6, 6.3, 8, 10.3; HANDOFF (H-12 rewritten with the owner's sign-in docs, H-13 to H-15 added).
- Verification: unit tests for redaction, globs, batching, truncation, run limit, caching, repair retry, concurrency and cancel, prompt fencing, schema validation, retry and `Retry-After`, the port (consent, permission, cancel, disconnect, sender checks), and the cache policy; end-to-end tests of explanations, text-only rendering, cache reuse, the consent gate, exclusion and redaction in the real payload, cache clearing, and an axe scan with explanations. Typecheck, lint, format check, Markdown lint, build, and `npm audit` pass locally. Not exercised: a real Anthropic or OpenAI call (H-15).
- Notes: A first redaction pass replaced an already-redacted key a second time with a less specific label; fixed and tested. The e2e cache survived between tests and hid the consent test until the harness cleared it.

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
