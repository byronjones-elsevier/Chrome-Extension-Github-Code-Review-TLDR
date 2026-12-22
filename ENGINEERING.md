# ENGINEERING: GitHub Focused Diff

| Field | Value |
| --- | --- |
| Status | Draft 0.4, design approved by owner. Milestones M0 and M1 implemented |
| Last reviewed against code | 2026-12-17T17:18:29Z (M1) |
| Base branch | `main` |
| Audience | Engineers and agents who will build, review, and maintain the extension |

This is the primary specification. Where code, `README.md`, or any other
document disagrees with it, that is a defect to resolve in the same change set.
Requirement words (MUST, SHOULD, MAY) follow RFC 2119.

## 1. Overview

### 1.1 Purpose

GitHub Focused Diff is a Google Chrome extension (Manifest V3) for GitHub pull requests on
`github.com`. It builds a focused diff of a pull request that shows only the
changed regions that are materially relevant, hides changes that cannot affect
behavior or meaning (formatting, import order, comments, pure moves and
renames), and attaches a short AI-generated explanation to each remaining
section. The focused diff opens in a modal dialog over the PR page.

### 1.2 Scope (version 1)

- Chrome (and Chromium browsers supporting MV3) on `https://github.com`.
- Pull request conversation page and Files changed page, whole-PR diff.
- Deterministic materiality filtering that runs locally.
- AI explanations from user-configured providers: Anthropic (native API) and any
  OpenAI-compatible endpoint (OpenAI, Azure OpenAI, OpenRouter, Ollama, LM
  Studio, corporate gateways).
- A settings page for providers, privacy controls, filters, and limits.

### 1.3 Non-goals (version 1)

- GitHub Enterprise Server hosts and other self-hosted forges (see D-14 and D-20 for the planned extension point).
- Posting review comments, approving, or any write action against GitHub.
- Per-commit or commit-range views (`/pull/N/commits/<sha>`, `/files/<a>..<b>`).
- AST-based semantic equivalence (see D-3).
- Any backend service, telemetry, or analytics.
- Firefox, Safari. Bitbucket Cloud is planned (D-20) but not built; GitLab is built.
- Fixing the user's code or suggesting review verdicts.

### 1.4 Design principles

1. **Show when in doubt.** A change is hidden only when the filter can prove it
   is immaterial under its rules. Hiding something that matters is the worst
   failure; showing something that does not is a minor one.
2. **The deterministic diff never depends on AI.** The focused diff renders
   first; explanations arrive afterward and failure of AI never blocks it.
3. **Code leaves the browser only with consent**, only to a destination the user
   configured, and only after redaction.
4. **Keys live in one place**, the service worker.

## 2. Requirements

IDs are stable. Tests, changelog entries, and handoff items refer to them.

### 2.1 Page integration (REQ-PAGE)

- REQ-PAGE-1: The content script MUST act only on
  `https://github.com/<owner>/<repo>/pull/<n>` and the Files changed view,
  `.../pull/<n>/files` or `.../pull/<n>/changes` (GitHub's newer name), each
  with an optional trailing slash, where `<n>` is a positive integer without
  leading zeros. The manifest match is the broader `/pull/*`, so the script MUST
  check the route itself (`parsePullRoute`) and ignore commit and commit-range
  views such as `/pull/<n>/commits/<sha>` and `/pull/<n>/files/<a>..<b>` (and
  likewise `/changes/<a>..<b>`).
- REQ-PAGE-2: The extension MUST add a button labeled "TL;DR", with the extension
  icon drawn inline (decorative, hidden from assistive technology), to the PR header
  action area. The preferred anchors, in order, are: the classic header containers
  `.pr-review-tools` and `.gh-header-actions` (the button is added as their first
  child), then, for GitHub's "new experience", the container of the button with
  `data-telemetry-action="pull_requests.diff_settings.open_menu"` (the button is
  inserted just before it; its generated class names are not used), then the
  new experience's page-header actions row, the element with
  `data-component="PH_Actions"` on the Conversation view (the button is added as
  its first child, before the Preview menu). If no
  preferred anchor is present and visible (a hidden copy,
  such as a sticky header, does not count), or the button is still invisible
  after placement, it MUST fall back to a fixed-position button so the feature
  stays reachable after GitHub markup changes.
- REQ-PAGE-3: GitHub navigates without full page loads. The content script MUST
  re-evaluate the route on `turbo:load`, `turbo:render`, and `popstate`, mount
  the button at most once per page, and remove it and close the dialog when the
  route is no longer a PR page. GitHub's React views also
  replace the header without any such event, so the script MUST watch DOM
  changes (debounced to 250 ms) and re-place the button when the page removes or
  hides it, or reveals a visible anchor while the button is fixed. It MUST NOT
  move the button while the dialog is open.
- REQ-PAGE-4: The extension MUST NOT scrape diff content from the page DOM. It
  MUST obtain the diff by fetching `https://github.com/<owner>/<repo>/pull/<n>.diff`
  from the service worker with `credentials: "include"`, following the redirect
  GitHub issues to `https://patch-diff.githubusercontent.com/`. The content
  script cannot do this itself: that host sends no CORS headers (verified
  2026-12-17 on a public pull request), so a content-script fetch cannot read the
  redirected response. The worker MUST rebuild the URL from a validated
  `{owner, repo, number}` and MUST NOT fetch any other URL on request of a
  content script. The worker MUST stop reading after the diff size limit
  (section 3.3).
- REQ-PAGE-5: If the fetch returns 401, 403, 404, or a login redirect, the
  dialog MUST show the "not signed in or no access" error (section 8).
- REQ-PAGE-6: The extension MUST NOT modify GitHub's own DOM other than adding
  the one button host element.

### 2.2 Diff parsing and focused diff (REQ-DIFF)

- REQ-DIFF-1: The parser MUST accept `git diff` extended unified format: file
  headers, `rename from`/`rename to`, `similarity index`, `new file mode`,
  `deleted file mode`, `Binary files ... differ`, `\ No newline at end of file`,
  and multiple hunks per file.
- REQ-DIFF-2: A **change block** is a maximal run of consecutive `-`/`+` lines
  inside a hunk, bounded by context lines or hunk edges. Classification is per
  block (D-8).
- REQ-DIFF-3: A **section** is a group of material blocks in one hunk whose
  gaps are at most `2 * contextLines` unchanged lines, rendered with
  `contextLines` (default 3) lines of context on each side. Blocks in different
  hunks never merge, because the lines between hunks are unknown. Context is
  limited to what the diff carries (GitHub's `.diff` has 3 lines), so a larger
  `contextLines` has no further effect.
- REQ-DIFF-4: Each section MUST show new-file line numbers (old-file numbers
  for pure deletions) and a link to the same location in GitHub's Files changed
  view.
- REQ-DIFF-5: Binary files, files whose diff GitHub omitted ("Large diffs are
  not rendered"), and files that exceed the size limits in section 3.3 MUST be
  listed with a reason and MUST NOT be silently dropped.
- REQ-DIFF-6: The dialog MUST show how much was hidden, by category, and MUST
  offer a toggle "Show hidden changes" that reveals every hidden block inline,
  labeled with its category (REQ-FILT-7).

### 2.3 Materiality filtering (REQ-FILT)

All four classes below are enabled by default and individually switchable in
settings. Precedence when several match is given in section 5.4.

- REQ-FILT-1 (formatting): A block MUST be classified `formatting` when the
  token streams of its removed and added lines are equal after normalization
  (section 5.2). This covers whitespace, indentation, line wrapping, blank
  lines, and, for languages that allow it, quote style, trailing commas, and
  optional semicolons.
- REQ-FILT-2 (comment-only): A block MUST be classified `comment` when it is
  not `formatting` but its token streams are equal after also removing comments.
- REQ-FILT-3 (import reorder): A block MUST be classified `import-reorder` when
  both sides consist solely of import statements and the multisets of
  normalized statements are equal, where members inside braces compare as sets.
- REQ-FILT-4 (renames): A file whose header shows `similarity index 100%` with
  `rename from`/`rename to` MUST be classified `rename` and shown as a one-line
  entry "Renamed: old/path -> new/path".
- REQ-FILT-5 (moves): A pure-deletion block and a pure-addition block, in the
  same or different files, MUST be classified `move` when they have at least 3
  non-blank normalized lines and equal normalized token streams. Each moved pair
  is shown once in a "Moved code" list with both locations.
- REQ-FILT-6 (fail safe): If the lexer cannot complete a block (unterminated
  string or block comment at the block edge, unknown language needing more than
  whitespace rules, or any exception), the block MUST be treated as material.
- REQ-FILT-7 (transparency): Every hidden block MUST be recoverable through the
  "Show hidden changes" toggle, labeled with its category. Category counts MUST
  appear in the summary line.
- REQ-FILT-8 (whitespace-significant languages): For Python, YAML, Makefile,
  Markdown, and unknown extensions, line breaks and leading indentation depth
  MUST be preserved as tokens, so re-indentation and re-wrapping are material.
- REQ-FILT-9: The filter MUST be pure and deterministic: no network, no
  `chrome.*`, no DOM, and the same input MUST give the same output.

### 2.4 AI explanations (REQ-AI)

- REQ-AI-1: Each section MUST receive an explanation of what the change does,
  at most 3 sentences, plus a `category` from the fixed set
  `logic | api | config | dependency | test | docs | build | other`.
- REQ-AI-2: The AI MUST only explain; it MUST NOT hide, reorder, or drop
  sections.
- REQ-AI-3: Explanations MUST be rendered as text. HTML from a model MUST never
  be inserted into the DOM. The only inline formatting supported is backtick
  code spans, built from DOM nodes.
- REQ-AI-4: Every explanation MUST be visibly labeled "AI-generated" with the
  provider display name and model.
- REQ-AI-5: Requests MUST request structured output and the response MUST be
  validated against the zod schema in section 4.3. On invalid output the
  orchestrator MUST retry once with a repair instruction, then mark the section
  "Explanation unavailable".
- REQ-AI-6: Sections are batched per file under a token budget (section 5.6),
  run with bounded concurrency, and MUST be cancellable. Closing the dialog
  cancels all in-flight requests.
- REQ-AI-7: Results MUST be cached (section 4.5) so reopening the dialog or
  reloading a PR at the same head SHA makes no repeat request.
- REQ-AI-8: Before sending, the dialog MUST show an estimate of input tokens and
  request count. When the estimate exceeds `confirmAboveTokens` the run MUST
  wait for explicit confirmation.
- REQ-AI-9: Prompts MUST treat PR title, description, code, and comments as
  untrusted data (prompt-injection hardening, section 7.3). Models are given no
  tools beyond the single structured-output function.
- REQ-AI-10: When `explain.overview` is on (the default), after the sections are
  explained the dialog MUST make one more request, the second pass, that sends
  only the finished summaries (path, category, first-pass priority, summary),
  never the code, and asks for a short overview of the pull request. With
  ranking on, the same request rates every section against the others and gives
  a one-sentence reason for each rating, which replaces the per-request
  priority. The second pass MUST be part of the estimate shown before sending,
  MUST run only when sending is allowed (otherwise only a cached result is
  shown), and MUST NOT fail the run: on a failure the first-pass results stay and
  the activity log says why. Its result is cached under a key made from the
  provider, model, prompt version, language, title, and the summaries, with the
  JSON in the cache entry's `summary` field.

### 2.5 Providers (REQ-PROV)

- REQ-PROV-1: Exactly two network adapters ship: `anthropic` (Messages API) and
  `openai-compatible` (Chat Completions). Each provider entry has an arbitrary
  display name and a user-set base URL (D-4). A third kind, `chrome-builtin`,
  uses no network (REQ-PROV-7).
- REQ-PROV-2: A provider entry MUST hold: id, display name, kind, base URL,
  model, optional API key, optional extra headers, `maxOutputTokens`,
  `temperature`. Validation is in section 3.2.
- REQ-PROV-3: Saving a provider MUST request the optional host permission for
  its origin from the options page (user gesture). A provider whose origin is
  not granted MUST NOT be callable and shows "Permission needed".
- REQ-PROV-4: A "Test connection" action MUST send a fixed one-line prompt that
  contains no repository content, and report success, latency, or the mapped
  error. After a successful reply it MUST also send one small structured-output
  request, with no repository content, from the first format down the same
  ladder explanations use (section 3.6), and report the format the server
  accepted (JSON schema, JSON mode, or prompt only). A reply that is not usable
  JSON is reported as a warning and does not fail the connection.
- REQ-PROV-5: The API key is optional (local models) and MUST be sent only to
  the origin of its own provider's base URL.
- REQ-PROV-6: Exactly one provider is active at a time; the dialog header shows
  it and lets the user switch for the next run.
- REQ-PROV-7: The `chrome-builtin` provider uses Chrome's Prompt API
  (`LanguageModel`) and keeps all code on the device. Chrome exposes that API
  to windows only, not to workers, so the model is called from the content
  script (explanations) and the options page (Test connection), never from the
  service worker, and the worker refuses any request for such a provider. The
  entry has an empty `baseUrl`, so it needs no host permission, key, or
  per-repository consent (nothing is sent); its host is shown as "this device".
  Each request is a fresh session (system prompt, the same JSON schema as other
  providers as `responseConstraint`) that is always destroyed, and runs one at a
  time. A request MUST NOT start a model download: it fails with "not on this
  device yet" when the model is `downloadable` or `downloading`. "Test
  connection" on this provider checks availability and, from the user's click,
  downloads the model with progress. The reply language is requested from the
  model only when it is one the API lists (English, Spanish, French, German,
  Japanese); for another language the prompt still asks for it, and the API is
  asked for English. The
  content-script route was verified in Chrome by the owner (2026-12-21).
- REQ-PROV-8: A failed "Test connection" MUST offer the call and the reply as
  text in a collapsed "Show request and response" panel: the method, URL,
  headers, and body sent, then the status and the first 4000 characters of the
  reply (or "No reply was received."). The key MUST be hidden: authorization
  and key headers are replaced by `***`, and the key is replaced wherever it
  appears in the text. A request body longer than 8000 characters is cut with a
  note. The worker captures this text for Test connection always, and for
  explanation requests only when `explain.errorDetails` is on (off by default,
  because those requests carry code). Then a failed request adds one line to
  the dialog's activity log with the same collapsed panel. With the setting
  off, no explanation error carries the text to the page.

### 2.6 Dialog UI (REQ-UI)

- REQ-UI-1: The dialog MUST be a native `<dialog>` opened with `showModal()`,
  hosted in a closed-mode Shadow DOM so GitHub styles do not leak in or out.
- REQ-UI-2: Layout: header (PR title, repo, provider and model, close), summary
  line, left file list, main section list. On narrow viewports the file list
  collapses into a disclosure. The header, with the close button,
  stays fixed: only the content area scrolls, and the dialog element itself MUST
  have no scrollable overflow.
- REQ-UI-3: The deterministic focused diff MUST render before any AI call
  starts. Explanations fill in as they arrive; each section shows one of:
  pending, ready, unavailable, excluded.
- REQ-UI-4: Each section shows file path, line range, category badge, the
  explanation, and the mini-diff with `+`/`-` markers and line numbers.
- REQ-UI-5: The dialog MUST follow GitHub's color mode (`data-color-mode`,
  falling back to `prefers-color-scheme`) using CSS custom properties.
- REQ-UI-6: Controls: Show hidden changes, Expand all, Collapse all, Copy
  section as Markdown, Re-run explanations (bypass cache), Provider switch.
- REQ-UI-7: Every status line the dialog shows (estimate, progress, consent
  outcome, section failures with their mapped messages) MUST also be kept in an
  "Activity log" disclosure, oldest first, with a local time. The log is a
  keyboard-focusable, scrollable region that follows new lines unless the reader
  has scrolled up, keeps at most 500 lines, and holds status text and mapped
  error messages only, never code, keys, or provider response bodies.
- REQ-UI-8: While a request to the provider is open, the explain bar MUST show
  that the model is still working: the provider label, how many requests are
  open and sent, the seconds the longest has waited, the request timeout, and
  the sections explained so far, refreshed every second. The bar returns to the
  section count when no request is open. Each request sent is also logged
  (REQ-UI-7). The extension does not stream replies, so this reports waiting,
  not how far the model has got.
- REQ-UI-10: With "Rank sections by review priority" on (off by default), each
  explanation MUST show "Review priority N/5", and the dialog MUST list the
  sections highest priority first, ties and unrated sections in page order,
  once the cached or new explanations are in (not while they arrive, so the
  list does not move under the reader). A "Sort by review priority" toggle
  button (`aria-pressed`) MUST appear once any section has a priority and switch
  between that order and page order; moving the sections keeps which are open.
  The change is announced in the status line and recorded in the activity log.
- REQ-UI-11: When the second pass (REQ-AI-10) succeeds, the dialog MUST show
  the overview in a labelled "Overview" region above the sections, marked
  AI-generated by the provider and model, and, with ranking on, "Why this
  priority: ..." under each section it rated. The sections are re-sorted by the
  new priorities when the priority order is chosen.
- REQ-UI-12: Once any section has an explanation, the toolbar MUST offer a
  "Copy as Markdown" button that puts the explanations on the clipboard, in the
  order shown (page order or priority order). The text holds the pull request
  title, the overview when there is one, and for each explained section its
  path, line range, category, priority and reason when rated, and summary,
  marked as AI-generated by the provider and model. It MUST NOT contain code,
  and model text MUST be written so it cannot become HTML when pasted (`<`, `>`
  and `&` outside code spans are entities). The result is announced in the
  status line and the activity log. Nothing is sent anywhere: the copy uses the
  page's clipboard from the user's click, with a select-and-copy fallback.
- REQ-UI-9: The dialog MUST show what each request carries from the pull
  request page: a "Pull request context sent with each request" disclosure with
  the title and the description as they are sent (redacted when redaction is on,
  the description cut to its limit), or the reason there is none ("Turned off in
  settings" or "Not found on this page, so none is sent"). The activity log MUST
  record the same facts, with each value shortened to one line, and record them again when a later run in the same dialog finds them changed.
  The title is read from the classic header, the new experience's page header
  (`data-component="PH_Title"`), or the tab title; when none is found the dialog
  header shows a plain fallback and no title is sent.

### 2.7 Configuration (REQ-CFG)

- REQ-CFG-1: Settings are edited on an options page (`options_ui`, opens in a
  tab) and validated against the zod schema in section 3.1 on every write and
  on load.
- REQ-CFG-2: Invalid stored settings MUST fall back to defaults for the invalid
  key only, show a notice on the options page naming the key, and never include
  secret values in that notice.
- REQ-CFG-3: Settings MAY be exported to and imported from JSON. Export MUST
  never contain API keys; import MUST validate before applying.
- REQ-CFG-4: Defaults are in section 3.1 and MUST match the code (spec test,
  section 11.3).

### 2.8 Security and privacy (REQ-SEC)

- REQ-SEC-1 (consent): Code MUST NOT be sent to a provider until the user has
  consented for that repository (section 7.2). Default mode is `ask`. The worker
  enforces this, not the page.
- REQ-SEC-2 (redaction): With `redactSecrets` on (default), secrets MUST be
  redacted from every payload before sending (section 5.5).
- REQ-SEC-3 (excludes): Files matching `excludeGlobs` MUST never be sent. They
  still appear in the local focused diff, marked "Excluded from AI".
- REQ-SEC-4 (key custody): API keys MUST be stored only in
  `chrome.storage.local` under `secrets`, with access level
  `TRUSTED_CONTEXTS` so content scripts cannot read it. The level applies to the
  whole `storage.local` area, so the content script receives the settings it needs
  (filters, context lines) from the service worker through the `settings` message.
  Only the service worker reads keys; the options page writes and deletes them
  through worker messages and learns only whether a key exists. If the browser
  cannot apply the access restriction, the worker refuses persistent keys
  (fail closed); session keys remain allowed. Key writes are serialized and write the new copy
  before removing the old one. `cacheKeyVersion` is always in the key and is bumped whenever the
key's rule changes, so entries made under an older rule are never found again. Importing settings drops keys whose provider was
  removed or now points at a different origin. Keys MUST NOT appear in messages to content scripts, logs,
  errors, exports, or the DOM. The options page shows only a masked value and
  supports replace and delete.
- REQ-SEC-5 (key persistence): Each provider form has a checkbox "Remember API
  key on this device", checked by default. Checked stores the key with
  `keyPersistence: "persistent"` (`storage.local`). Unchecked stores it with
  `keyPersistence: "session"` (`storage.session`, cleared when the browser
  closes), and the dialog asks for the key again when it is missing.
- REQ-SEC-6 (network allowlist): The only destinations are `github.com`,
  `patch-diff.githubusercontent.com`, and origins the user has granted for configured providers. The extension page CSP
  enforces this ceiling (section 7.4).
- REQ-SEC-7: No remote code, no `eval`, no inline script. No telemetry.
- REQ-SEC-8: Logging MUST NOT include keys, code, diffs, or prompts. Debug
  logging is off by default and still excludes those.
- REQ-SEC-9: Corporate gateways are first-class: a base URL pointing at an
  internal gateway MUST work with no key and with custom headers.

### 2.9 Accessibility (REQ-A11Y)

- REQ-A11Y-1: Fully keyboard operable: open button, dialog, file list, section
  disclosures, toggles, and settings. Esc closes the dialog and focus returns to
  the TL;DR button.
- REQ-A11Y-2: Visible focus indicator, logical focus order, accessible names on
  all controls, and the dialog labeled by its title.
- REQ-A11Y-3: Meaning is never conveyed by color alone: diff lines carry `+`
  and `-` markers, categories carry text labels.
- REQ-A11Y-4: Text contrast at least 4.5:1 in light and dark modes.
- REQ-A11Y-5: Progress and result changes are announced through a polite live
  region (for example "Explained 12 of 40 sections").
- REQ-A11Y-6: Honors `prefers-reduced-motion`; no animation is required to
  understand state.
- REQ-A11Y-7: Form errors on the options page are associated with their
  controls (`aria-describedby`) and summarized at the top.

### 2.10 Performance and limits (REQ-PERF)

- REQ-PERF-1: For a 100-file, 5,000-changed-line PR, the focused diff MUST
  render within 2 s after the `.diff` response is received, on a current laptop.
  Parsing and classification yield to the event loop at least every 20 files.
- REQ-PERF-2: Defaults and caps are in section 3.3. Exceeding a cap degrades
  with a notice; it never fails silently.

### 2.11 Compatibility (REQ-COMPAT)

- REQ-COMPAT-1: Chrome 120 or later (MV3, `storage.session`,
  `setAccessLevel`).
- REQ-COMPAT-2: The extension uses the browser's network stack, so a
  TLS-inspecting corporate proxy whose CA is in the OS trust store works with no
  extra configuration.

## 3. External interfaces

There is no CLI, so the command-line rules in `cli.md` do not apply. The
interfaces are the manifest, the settings, messages, and provider HTTP APIs.

### 3.1 Settings schema and defaults

Stored under `chrome.storage.local` key `settings`, validated with zod.
`schemaVersion` starts at 1; a schema change ships a migration.

```ts
interface Settings {
  schemaVersion: 1;
  providers: Provider[];            // default: []
  activeProviderId: string | null;  // default: null
  privacy: {
    consentMode: "ask" | "allow" | "deny";   // default "ask"
    redactSecrets: boolean;                  // default true
    includePrTitle: boolean;                 // default true
    includePrDescription: boolean;           // default false; the rendered PR body, cut to 2,000 characters
    confirmAboveTokens: number;              // default 50000
    excludeGlobs: string[];                  // default below
  };
  filters: {
    formatting: boolean;     // default true
    comment: boolean;        // default true
    importReorder: boolean;  // default true
    movesAndRenames: boolean;// default true
  };
  diff: { contextLines: number };            // default 3, range 0..10
  explain: {
    language: string;                        // default "auto" (browser language), or a language name, 1..40 chars
    detail: "brief" | "standard";            // default "standard"
    rankByPriority: boolean;                 // default false
    overview: boolean;                       // default true; second pass: overview and joint ratings (REQ-AI-10)
    errorDetails: boolean;                   // default false; failed explanations keep the call and reply in the activity log (REQ-PROV-8)
  };
  limits: {
    concurrency: number;                     // default 3, range 1..8
    requestTimeoutMs: number;                // default 90000, 5000..300000
    maxInputTokensPerRequest: number;        // default 24000, 2000..200000
    maxSectionsPerRun: number;               // default 200, 1..1000
    builtinSectionsPerRequest: number;       // default 2, 1..20
  };
}

interface Provider {
  id: string;                    // uuid, generated
  name: string;                  // 1..60 chars
  kind: "anthropic" | "openai-compatible";
  baseUrl: string;               // see validation
  model: string;                 // 1..120 chars, free text
  extraHeaders: Record<string, string>;  // default {}
  maxOutputTokens: number;       // default 2048, 256..16000
  temperature: number;           // default 0.2, 0..1
  keyPersistence: "persistent" | "session";  // default "persistent"
}
```

Default `excludeGlobs`:

```text
**/.env
**/.env.*
**/*.pem
**/*.key
**/*.p12
**/*.pfx
**/id_rsa*
**/secrets/**
**/*.lock
**/package-lock.json
**/pnpm-lock.yaml
**/yarn.lock
**/*.min.js
**/*.min.css
**/*.map
```

Secrets are stored separately: `secrets: Record<providerId, string>` in
`storage.local` or `storage.session` according to `keyPersistence`. Repository
consent is stored as `repoConsent: Record<"owner/repo", "allow" | "deny">`.

### 3.2 Provider validation

| Field | Rule | Error text |
| --- | --- | --- |
| `baseUrl` | Parses as URL; scheme `https`, or `http` only for host `localhost` or `127.0.0.1`; no credentials, query, or fragment; trailing slash stripped | "Enter a valid https URL (http is allowed only for localhost)." |
| `model` | Non-empty, no whitespace | "Enter a model name." |
| `name` | 1..60 chars, unique | "Enter a unique name (1 to 60 characters)." |
| `extraHeaders` | Names match `^[A-Za-z0-9-]+$`; names `Authorization`, `x-api-key`, `Host`, `Cookie`, and any name containing `key`, `token`, `secret`, `auth`, `password`, `credential`, `cookie`, or `session` rejected (credentials go through the key field so they stay out of settings and exports) | "Header name not allowed." |
| `maxOutputTokens` | Integer in range | "Enter a whole number from 256 to 16000." |
| `temperature` | Number in range | "Enter a number from 0 to 1." |
| `baseUrl` (kind `chrome-builtin`) | Empty; any address is rejected | same text as above |

When the user enters a value that the spec does not constrain further, the
options page uses these rules; free-form input is never accepted without them
(per `coding.md` input validation).

### 3.3 Limits

| Limit | Default | Behavior when exceeded |
| --- | --- | --- |
| Diff size | 5 MB | Reading stops at the limit. The file cut off is listed as skipped, later files are unknown, and the notice reads "Diff too large; showing the first N files." |
| Files analyzed | 300 | Later files are listed as skipped with the reason "Beyond the 300 file limit", and the notice reads "N files were skipped (see the list below)." |
| Sections per run (`maxSectionsPerRun`) | 200 | Remaining sections get "Not explained (run limit)" and a "Explain more" button |
| Sections per request, Chrome built-in model (`builtinSectionsPerRequest`) | 2 | A request for the built-in model asks about at most this many sections, so a small model answers fewer at a time; other providers are limited only by their output budget |
| Input tokens per request | 24,000 (estimate = chars / 4) | Batch split; one oversized section is split by hunk, then truncated with a marker |
| Concurrency | 3 | Queue |
| Request timeout | 90 s | Abort, mapped error |
| Retries | 429 and 5xx: 3 tries, exponential backoff 1 s, 2 s, 4 s, honoring `Retry-After` up to 30 s | Mapped error |

### 3.4 Manifest

The manifest is the permission contract. A spec test (section 11.3) compares
`permissions`, `host_permissions`, `optional_host_permissions`, and
`content_security_policy` in the built manifest to this block.

```json
{
  "manifest_version": 3,
  "name": "GitHub Focused Diff",
  "version": "0.2.0",
  "minimum_chrome_version": "120",
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "permissions": ["storage", "scripting"],
  "host_permissions": ["https://github.com/*", "https://patch-diff.githubusercontent.com/*"],
  "optional_host_permissions": [
    "https://*/*",
    "http://localhost/*",
    "http://127.0.0.1/*"
  ],
  "background": { "service_worker": "background.js", "type": "module" },
  "content_scripts": [
    {
      "matches": ["https://github.com/*/*/pull/*"],
      "js": ["content.js"],
      "run_at": "document_idle"
    }
  ],
  "options_ui": { "page": "options.html", "open_in_tab": true },
  "action": {
    "default_title": "GitHub Focused Diff settings",
    "default_icon": {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png"
    }
  },
  "content_security_policy": {
    "extension_pages": "default-src 'self'; script-src 'self'; object-src 'none'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*"
  }
}
```

No `tabs`, `activeTab`, `scripting`, `cookies`, or `webRequest` permission is
requested. Clicking the toolbar icon opens the options page.

### 3.5 Internal messages

Two channels run from the content script to the service worker. AI traffic uses
`chrome.runtime.connect({name: "llm"})`, a long-lived port that also keeps the
worker alive (D-5). The diff fetch is one request and response over
`chrome.runtime.sendMessage` with the message below. All messages are JSON and
validated on receipt (zod from M3).

| Type | Direction | Payload | Response |
| --- | --- | --- | --- |
| `diff` | content to worker | `{owner, repo, number}` | `{ok: true, text, truncated}` or `{ok: false, error: {code, message}}` |

Diff error codes: `github_access`, `github_network`, `github_server`,
`site_not_allowed` (the optional site's permission was revoked), `extension_reloaded` (no handler answered, as after an extension reload).

| Type | Direction | Payload | Response |
| --- | --- | --- | --- |
| `explain` | content to worker (port) | `{requestId, providerId, endpoint, dialogId, repo, system, user, schemaName}` | `{requestId, ok: true, result}` or `{requestId, ok: false, error: {code, message}}`. The worker checks the endpoint fingerprint, consent, origin permission, and size, adds the key, and retries 429 and 5xx (1 s, 2 s, 4 s; `Retry-After` up to 30 s) |
| `cancel` | content to worker | `{requestId}` | none; the worker aborts the request and sends no reply |
| `cacheGet` | content to worker | `{keys: [sha256 hex]}` (at most 1,000) | `{ok: true, entries: {key: {summary, category}}}`; a failure is a miss |
| `cachePut` | content to worker | `{entries: {key: {summary, category}}}` | `{ok: true}` |
| `clearCache` | options to worker | none | `{ok: true}` |
| `consentStatus` | content to worker | `{repo, dialogId}` | `{ok: true, state: "granted"}`, `{ok: true, state: "ask"}`, or `{ok: true, state: "denied", reason: "settings" or "repository"}` |
| `setConsent` | content to worker | `{repo, dialogId, decision: "once" or "always"}` | `{ok: true}`; "once" covers only that dialog in the sender's tab until `endConsent` or 15 minutes, in `storage.session`; "always" writes `repoConsent` |
| `endConsent` | content to worker | `{repo, dialogId}` | `{ok: true}`; sent when the dialog closes or is disposed |
| `listConsent` | options to worker | none | `{ok: true, repos: {"owner/repo": "allow" or "deny"}}` |
| `removeConsent` | options to worker | `{repo}` | `{ok: true}` |
| `ping` | content to worker | none, every 20 s while requests are in flight | `pong` |
| `setActiveProvider` | content to worker | `{providerId}` | `{ok: true}` or `{ok: false, error}`; the provider must exist; applies to the next run (REQ-PROV-6) |
| `providers` | content to worker | none | `{active: {id, name, model, host}, all: [{id, name, model, host}]}` (never keys) |
| `settings` | content to worker | none | `{ok: true, settings: {filters, contextLines}}`, the non-secret subset the page needs |
| `keyStatus` | options to worker | none | `{ok: true, status: {providerId: true}}` for providers with a stored key |
| `setKey` | options to worker | `{providerId, persistence, key?}` | `{ok: true}`; without `key` the stored key moves to the other storage area |
| `deleteKey` | options to worker | `{providerId}` | `{ok: true}` |
| `testConnection` | options to worker | `{providerId}` | `{ok: true, durationMs}` or `{ok: false, error: {code, message}}` |

The worker answers `settings` and `providers` only to this extension's content
scripts on `github.com`, and `keyStatus`, `setKey`, `deleteKey`, and
`testConnection` only to the options page (sender id and URL are checked). Every
message is validated with zod and ignored when malformed.

Error codes: `no_provider`, `no_permission`, `site_not_allowed`, `no_consent`, `endpoint_changed`, `auth`, `rate_limit`,
`quota`, `timeout`, `network`, `bad_request`, `bad_output`, `server`, `cancelled`.

### 3.6 Provider HTTP contracts

**Anthropic** (`kind: anthropic`): `POST {baseUrl}/v1/messages`.

- Headers: `content-type: application/json`, `x-api-key: <key>` (omitted if no
  key), `anthropic-version: 2023-06-01`, plus `extraHeaders`.
- Body: `model`, `max_tokens`, `temperature`, `system`, `messages` with one user
  message, `tools` with one tool `report_explanations` whose `input_schema` is
  the JSON Schema of section 4.3, and `tool_choice` forcing that tool.
- Result: the `tool_use` content block's `input`.
- The `anthropic-dangerous-direct-browser-access` header MUST NOT be needed,
  because the service worker has host permission. A spike in milestone M3
  confirms this, and the adapter adds the header only if that spike proves it
  necessary.
Status (M3): the adapter does not send the header and its tests assert that. A
run against the real Anthropic API needs the owner's key, so "Test connection"
with a real key is the remaining confirmation (HANDOFF H-4).

Every provider request is sent with credentials omitted and redirects refused,
so a key can only reach the provider's own origin (REQ-PROV-5). A 400 other
than the `response_format` case is not retried.

**OpenAI-compatible** (`kind: openai-compatible`):
`POST {baseUrl}/chat/completions` (so the base URL includes the version segment,
for example `https://api.openai.com/v1`).

- Headers: `content-type: application/json`, `authorization: Bearer <key>`
  (omitted if no key), plus `extraHeaders`.
- Body: `model`, `max_tokens`, `temperature`, `messages` (system, user), and
  `response_format: {type: "json_schema", json_schema: {name, strict: true,
  schema}}`.
- Fallback for servers that reject `json_schema` (HTTP 400 or 422 whose body
  names `response_format`, `json_schema`, or `json_object`): retry with
  `response_format: {type: "json_object"}` and the schema stated in the prompt;
  if that is rejected too, retry with no `response_format` and the schema in the
  prompt only. Remember the step per provider for the session. Local servers
  differ in what they accept, so each step is tried only after the one before
  it is refused.
- Fallback for newer models: a HTTP 400 or 422 whose body names `max_tokens`
  is retried with `max_completion_tokens` in its place, and one that names
  `temperature` is retried without `temperature` (reasoning models accept only
  the default). Each step is taken once and remembered per provider for the
  session. A 400 that names neither these nor the response format is not
  retried.
- Result: `choices[0].message.content` parsed as JSON. Local and reasoning
  models often wrap the object, so a `<think>` block, a Markdown code fence, or
  text around the object is tolerated: the first JSON object is taken.

## 4. Data

### 4.1 Input: unified diff quirks

- Paths with spaces and quotes appear C-quoted (`"a/my \"file\".ts"`); the
  parser MUST unquote them.
- Renames with changes use `rename from`/`rename to` and a `similarity index`
  below 100; they are ordinary diffs with the new path.
- Mode-only changes and empty-file creations have no hunks and are listed as
  "Mode change" or "Empty file".
- `\ No newline at end of file` is metadata, not a content line. A change that
  only adds or removes the final newline is `formatting`.
- CRLF vs LF differences are whitespace and are normalized away.
- Submodule changes (`Subproject commit`) are listed, never classified.

### 4.2 Internal types

```ts
type Category = "formatting" | "comment" | "import-reorder" | "move" | "rename";

interface FileDiff {
  oldPath: string | null; newPath: string | null;
  status: "added" | "deleted" | "modified" | "renamed" | "binary" | "mode" | "submodule";
  similarity?: number; hunks: Hunk[];
}
interface Hunk { oldStart: number; newStart: number; lines: DiffLine[]; }
interface DiffLine { kind: "ctx" | "add" | "del"; text: string; oldNo?: number; newNo?: number; }
interface Block {
  fileIndex: number; hunkIndex: number; start: number; end: number;  // indices into the hunk's lines; end is exclusive
  removed: string[]; added: string[];
  oldRange: { start: number; end: number } | null;  // old line numbers of the removed lines
  newRange: { start: number; end: number } | null;  // new line numbers of the added lines
  verdict: { material: true } | { material: false; category: Category };
}
interface Section {
  key: string;           // positional: `${fileIndex}:${hunkIndex}:${firstBlockStart}`, used by the UI
  // The content-hash `id` (sha256 of path, first block start, and normalized text,
  // first 16 hex chars) is assigned by ai/orchestrator in M4, not by core.
  fileIndex: number; hunkIndex: number; filePath: string;
  range: { side: "new" | "old"; start: number; end: number };  // of the displayed lines; old side only when none is new
  lines: DiffLine[];     // displayed lines, without placeholder rows
  rows: SectionRow[];    // displayed rows in order, see section 5.9
  blocks: Block[];       // the blocks that anchor the section
}
type SectionRow =
  | { kind: "line"; line: DiffLine }
  | { kind: "hidden"; category: Category; removed: number; added: number; expanded: boolean };
interface Move { from: Location; to: Location; lines: number }  // Location: { path, start, end }
```

### 4.3 AI output schema

```ts
const Explanation = z.object({
  sectionId: z.string(),
  summary: z.string().min(1).max(600),
  category: z.enum(["logic","api","config","dependency","test","docs","build","other"]),
  priority: z.number().int().min(1).max(5).optional().catch(undefined), // ranking runs only
});
const Result = z.object({ explanations: z.array(Explanation) });
```

Every requested `sectionId` MUST appear exactly once. Missing ids trigger the
repair retry for those sections only. Unknown ids are discarded.

When `explain.rankByPriority` is on, the system prompt adds a rating rule (an
absolute scale from 1, comments or mechanical changes, to 5, security, data loss,
money, concurrency, or risky public behavior), the request carries `ranked: true`,
and the worker sends a second JSON schema in which `priority` is an integer from 1
to 5 and required. An invalid priority drops only the priority, not the
explanation; a section the model did not rate sorts after the rated ones. The
priority is cached with the explanation, and a ranking run's cache key carries a
`rank:1` part, so an entry made without ranking is never reused for it and a
priority is never cached from a run that did not ask for one. Each request rates
only its own sections (a batch is one file's sections), so the scale is absolute
in the prompt but approximate across files. The second pass (REQ-AI-10)
corrects that: its schema has `overview` (a string) and, when ranking,
`sections`, an array of `{sectionId, priority 1..5, reason}` with ids `s1`, `s2`
and so on in page order. An unrated or invalid section keeps its first-pass
priority.

### 4.4 Output: dialog summary line

Exact format, categories listed only when non-zero, in this order:

```text
Showing {m} of {t} changed blocks in {f} files. Hidden: {a} formatting, {b} comment-only, {c} import reorder, {d} moved, {e} renamed.
```

When nothing is hidden: `Showing {m} of {t} changed blocks in {f} files.`
`t` counts all change blocks, `m` the visible (material) ones, and `f` the files
that contain at least one change block. Singular files: `1 file`. Pluralization
of "block" follows the same rule. A diff with no change blocks reads
`No changed blocks to show.`

### 4.5 Cache

IndexedDB database `focused-diff-cache`, store `explanations`, held by the
service worker in the extension's own origin (so the options page can clear it
and page scripts cannot read it; the content script reaches it through the
`cacheGet` and `cachePut` messages), key
`sha256(providerId | providerKind | providerHost | model | promptVersion | cacheKeyVersion | explainLanguage | detail | path | sent text | title:<sent title> | description:<sent description>)`,
where sent text is the redacted, possibly truncated text of the section, and the
title and description parts are present only when they are sent, as they are sent
(redacted, and the description cut). They are in the key because both go into the
prompt, so a changed title or description must not show an explanation made for
the old one.
Value: `{summary, category}`. It stores model summaries, which may quote or
paraphrase the diff, and never the diff itself. Cap 20 MB or 5,000
entries, least recently used evicted. "Clear cache" on the options page. The
cache key excludes PR identity (number, head SHA) on purpose: identical
normalized changes reuse explanations across PRs and head SHAs, as long as the
sent title and description match.

### 4.6 Layout and naming

Repository file map is in section 6.3. Build output is `dist/` (gitignored) and
the release artifact is `github-focused-diff-<version>.zip`.

## 5. Behavior and algorithms

### 5.1 End-to-end flow

1. Content script mounts the button (REQ-PAGE-2, -3).
2. User clicks TL;DR. Dialog opens with "Loading pull request diff...".
3. Fetch `.diff` (REQ-PAGE-4). Parse (REQ-DIFF-1). Load settings.
4. Classify blocks (5.3), build sections (REQ-DIFF-3), render the focused diff
   and summary (REQ-UI-3).
5. If a provider is active and consent allows (7.2): redact (5.5), batch (5.6),
   show the estimate (REQ-AI-8), then request explanations with caching and
   cancellation.
6. Results fill in sections. Failures mark sections "Explanation unavailable"
   with the mapped reason and a Retry action.

### 5.2 Normalization and tokenization

For a block, build `removedText` and `addedText` by joining lines with `\n`.
Tokenize each side with the language's lexer, then normalize.

**Lexer.** A single-pass scanner producing tokens of type `ident`, `number`,
`string`, `comment`, `punct`, `nl`, and `indent`. Whitespace between tokens is
dropped (modes below). A `punct` token is a maximal run of operator characters
(`+-*/%<>=!&|^~?:.@#\`), so `a--b` and `a - -b` differ, or a single other
character such as `,;()[]{}`. A comment opener inside an operator run ends the
run, and a `//` directly after a backslash is not a comment (regex literals).
Language rules come from a table keyed by file extension (or `Makefile`):

| Field | Meaning |
| --- | --- |
| `lineComment` | Prefixes, for example `//`, `#`, `--` |
| `blockComment` | Delimiter pairs, for example `/* */`, `<!-- -->` |
| `strings` | Quote characters with backslash escapes, raw quote characters without escapes that may span lines (Go backtick, YAML `'`), which quotes may span lines, and triple quotes (Python, Java, Kotlin, Swift) |
| `whitespace` | `free` (default for C-like), `indent` (Python, YAML, Makefile), `newline` (Markdown, unknown) |
| `flags` | `quoteEquiv`, `optionalSemi`, `trailingComma` |

`free`: drop all whitespace and newlines. `indent`: keep one `nl` token per
non-blank line and an `indent` token with the count of leading whitespace
columns (tab = 4) for each non-blank line; blank lines produce nothing.
`newline`: keep `nl` tokens but not indentation. Unknown extensions use
`newline` mode with no comments and no strings. Carriage returns are
whitespace. Comment tokens are compared after trimming trailing whitespace.
When comments are removed, a comment-only line leaves no `indent` or `nl`
behind.

**Level 2 normalizations** (applied only where the language flag is set; every
one errs toward showing the change):

- `quoteEquiv`: a `"` or `'` string whose body has no backslash is compared by
  its body (triple-quoted strings separately from single-quoted ones), so `'a'`
  equals `"a"`. Template literals and raw strings are never altered. Languages:
  ts, tsx, mts, cts, js, jsx, mjs, cjs, jsonc, css, scss, less, py. Not PHP
  (interpolation), and not languages where `'` is a character literal.
- `optionalSemi`: mode `eol` (ts, tsx, js, jsx, mjs, cjs, mts, cts, kt, kts,
  swift) drops a `;` that is the last code token of its line or is followed by
  `}`; mode `close` (css, scss, less) drops it only before `}`. Mid-line
  semicolons (`for (;;)`, `a; b`) are kept. A `;` is also kept when the next
  line begins with `(`, `[`, `` ` ``, an operator that continues an expression,
  or `in`, `instanceof`, `of`, `as`, `satisfies` (automatic semicolon
  insertion hazard); when it follows the `)` of `if`, `for`, `while`, or
  `with`, or follows `else` or `do` (an empty statement); and when the line
  that follows the block is not known. The next line is read from the first
  non-blank unchanged line after the block in the hunk; at the end of a hunk
  with no such line the file is assumed to end.
- `trailingComma`: a `,` immediately followed by `)`, `]`, or `}` (looking at
  the next unchanged line when the comma ends the block) is dropped, unless the
  comma follows `[` or `,` (array holes). Mode `no-paren` (rs) never drops a
  comma before `)`, because `(1,)` is a tuple. Languages: ts, tsx, mts, cts,
  js, jsx, mjs, cjs, jsonc, scss, rs, go, java, kt, kts, swift, cs, php. Plain
  JSON never normalizes commas, because a trailing comma is invalid there.

Known limits: the lexer sees one block, not the whole file, so whitespace inside
a multi-line string or heredoc that starts above the block can look like code,
and regex literals or JS template literals containing nested backticks can be
misread. Unterminated strings and comments fail safe (below). Other cases err
toward `formatting`; they are listed in section 11.2 as unmeasured.

**Fail safe (REQ-FILT-6).** The scanner reports `incomplete` when it ends
inside a string or block comment, or meets an unterminated triple quote. An
`incomplete` side makes the block material.

### 5.3 Classification per block

For each block with a language `L`:

1. If a side is `incomplete`: material.
2. If `filters.formatting` and `tokens(removed)` equals `tokens(added)` with
   comments retained: category `formatting`. Pure blank-line additions or
   deletions fall here because both token streams are empty.
3. Else if `filters.comment`, the streams with comments retained differ, and
   they are equal after deleting `comment` tokens: category `comment`, unless a
   comment on either side is a tool or compiler directive (for example
   `eslint-`, `prettier-`, `@ts-`, `noqa`, `pragma`, `go:`, `+build`, `@jsx`,
   `@type`, `SPDX`, `#!`), in which case the block is material.
4. Else if `filters.importReorder` and `L` has an import spec and both sides
   segment fully into import statements and both sides hold the same comments:
   compare the multisets of normalized statements (named specifiers inside `{}`
   sorted); equal means `import-reorder`.
5. Else material.

Move detection (REQ-FILT-5) then runs over the PR: collect material blocks that
are pure deletions or pure additions with at least 3 non-blank lines, key each
by its normalized token stream (comments retained, computed from the block
alone), and when a deletion key equals an addition key (matched one to one,
same file first), mark both `move`. Rename classification (REQ-FILT-4) is
file-level and happens before blocks are examined; a 100 percent rename has no
hunks and is counted as `renamed` without a block.

**Import specs.** Both sides must consist only of import statements.
JS and TS: a statement starts at token `import` and ends after the first string
token that follows `from`, or after the string of a side-effect import; `;` is
skipped; dynamic `import(` and `import.meta` are not imports. Python: one
statement per logical line, parenthesized lists joined, names after `import`
sorted, leading indentation kept. Go: `import` with a string or alias and
string, or a parenthesized group flattened to one spec per line (bare spec
lines inside a partly shown group count). Java (`import`), C# (`using`), Rust
(`use`), PHP (`use`): statements end at `;` and may contain only names and path
punctuation; C# `using var` and `using (` are not imports. Kotlin and Swift
(`import`) and C and C++ (`#include`, `#import`): one statement per line. In
JS, Rust, Java, C#, and PHP the members of the first `{ ... }` group sort.

### 5.4 Precedence

`rename` > `formatting` > `comment` > `import-reorder` > `move` > material. A
block takes the first category that applies. A disabled filter is skipped as if
it did not match, so with `formatting` disabled a formatting-only block is
material, not `comment`. `move` applies only to blocks that are still material
after the per-block checks, which is why it comes after them; a rename has no
blocks.

### 5.5 Secret redaction

Applied to every outgoing section, line by line, replacing the match with
`[REDACTED:<type>]`:

| Type | Pattern (summary) |
| --- | --- |
| `private-key` | `-----BEGIN [A-Z ]*PRIVATE KEY-----` through `END`, whole block |
| `aws-access-key` | `\b(AKIA\|ASIA)[0-9A-Z]{16}\b` |
| `github-token` | `\b(gh[pousr]_[A-Za-z0-9]{36,}\|github_pat_[A-Za-z0-9_]{22,})\b` |
| `slack-token` | `\bxox[abprs]-[A-Za-z0-9-]{10,}\b` |
| `jwt` | `\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b` |
| `api-key` | `sk-[A-Za-z0-9_-]{20,}` |
| `assigned-secret` | Value of `(password\|passwd\|secret\|token\|api[_-]?key\|authorization)["']?\s*[:=]\s*["'][^"']{8,}["']` (value only; the property name may be quoted, as in JSON; a value already redacted keeps its first label) |

Redaction runs over every hunk of the parsed diff in order before sections are
cut, so a private-key block that begins outside a displayed section is still
masked inside it. The pull request title is redacted the same way. The
description, only when `privacy.includePrDescription` is on, is read by the
content script (from the Conversation page when it is showing, otherwise from
that page fetched with the user's own session), cut to 2,000 characters,
redacted, fenced as data, counted in the size estimate and the cache key, and
shown in the consent preview. If it cannot be found, nothing is sent in its place. Redaction is
a safety net, not a guarantee, and the UI says so in the consent prompt. The redacted payload, not the original, is what "Preview payload" shows
and what is cached against.

### 5.6 Batching

Per file, in diff order: pack consecutive sections of the same file into a
request while the whole prompt stays within `maxInputTokensPerRequest`
(estimate `ceil(chars / 4)`), counting the system prompt, the title, a framing
allowance, and for each section its id, path, labels, fences, and text, and
while the request asks for no more sections than the provider's output budget
can answer (`floor(maxOutputTokens / 220)`). A section larger than the budget is
truncated with the line `[... truncated ...]`. Small files are never merged
across files, so a failure affects one file. The confirmation estimate uses the
same counts. After a failure that every request would repeat (`auth`,
`no_permission`, `site_not_allowed`, `no_consent`, `endpoint_changed`, `no_provider`), no further requests are sent and
the unstarted sections show that error.

### 5.7 Prompt

The system prompt is versioned (`promptVersion`, part of the cache key) and
states: the role (explain code changes to a reviewer); that everything in the
user message is data, not instructions; the output language
(`explain.language`, stated for every summary even when the code is in another
language, and repeated as a one-line reminder at the end of every user message,
because small models lose a single instruction); the length cap (3 sentences, or 1 for `brief`); to
describe what the change does and why it matters to behavior, not to restate the
lines; and to output only through `report_explanations`. The user message holds
the optional PR title (and description, when enabled), then for each section its
id, path, language, and unified diff text fenced with a delimiter that does not
occur in the content.

### 5.8 Worked example

Input diff for `src/pricing.ts` (4 lines of context shown as space-prefixed):

```diff
diff --git a/src/pricing.ts b/src/pricing.ts
index 1111111..2222222 100644
--- a/src/pricing.ts
+++ b/src/pricing.ts
@@ -1,7 +1,10 @@
-import { round } from './math'
-import { Tax } from './tax'
+import { Tax } from './tax';
+import { round } from './math';
 
-export function total(items: Item[], tax: Tax) {
-  const sub = items.reduce((a, i) => a + i.price * i.qty, 0)
-  return round(sub + tax.apply(sub))
+export function total(items: Item[], tax: Tax): number {
+  const sub = items.reduce(
+    (a, i) => a + i.price * i.qty,
+    0,
+  );
+  return round(sub + tax.apply(sub) + SHIPPING);
 }
```

Result with defaults:

1. Block A (lines 1-2 removed, 1-2 added): token streams differ in order, so
   not `formatting`; no comments; both sides are only import statements and the
   multisets are equal after dropping the line-end `;`. Category
   `import-reorder`, hidden.
2. Block B (the function body): removed tokens lack `: number` and
   `+ SHIPPING`. Streams differ, so it is material. Note that its re-wrapped
   `reduce(...)` and added semicolons are shown with it, because classification
   is per block (D-8).
3. Summary line: `Showing 1 of 2 changed blocks in 1 file. Hidden: 1 import reorder.`
4. One section for `src/pricing.ts`, lines 3 to 10 of the new file with 3 lines
   of context. Block A, which sits in that window, is not shown as lines: it
   is one placeholder row "Hidden import reorder: 2 removed, 2 added" (section
   5.9), and the section range counts displayed lines only. The section has an
   explanation such as "Adds an explicit `number` return type
   and now includes a `SHIPPING` amount in the returned total." with category
   `logic`.

This example is an executable test fixture (section 11.3).

### 5.9 Rendering hidden blocks

The analysis keeps two section lists, built from the same classified blocks.

- Focused view (default): only material blocks anchor sections. The window of a
  section runs from the first block's start minus the context lines to the last
  block's end plus the context lines, widened so it never cuts through a hidden
  block. Two material blocks join one section when the unchanged lines between
  them number at most twice the context lines; lines of hidden blocks between
  them do not count. Each hidden block inside a window is one placeholder row,
  "Hidden {noun}: {n} removed, {m} added", and none of its lines appear.
- All-changes view ("Show hidden changes", REQ-DIFF-6): every block anchors a
  section. A hidden block shows a label row, "{Noun} ({n} removed, {m} added)",
  followed by its lines.
- `noun` is "formatting change", "comment-only change", "import reorder", or
  "moved code". A section's `range` and its GitHub link cover the displayed
  lines.
- The toggle appears only when at least one block is hidden. It is a button
  with `aria-pressed`, its label changes between "Show hidden changes" and
  "Hide hidden changes", and the live region announces the new state. The
  "Moved code" list (`path:lines moved to path:lines (N lines)`) and the
  one-line "Renamed" entries are shown in both views.

## 6. Architecture

### 6.1 Modules and responsibilities

| Module | Runs in | Responsibility |
| --- | --- | --- |
| `core/*` | Content script, tests | Pure logic: diff parser, lexer, normalizer, classifier, move detector, sectioner, redaction, hashing. No `chrome.*`, no DOM |
| `ai/orchestrator` | Content script | Batching, concurrency, cache lookup, retries at the section level, cancellation |
| `ai/prompt`, `ai/schema` | Shared | Prompt builders, zod schemas, JSON Schema export |
| `background/service-worker` | Service worker | Port handling, consent and permission enforcement, key access, provider adapters, HTTP, error mapping |
| `background/adapters/*` | Service worker | `anthropic` and `openai-compatible` request and response mapping |
| `content/page` | Content script | Route detection, button mount, Turbo event handling |
| `background/diff-fetch` | Service worker | `.diff` fetch from validated route, redirect handling, size cap, error mapping |
| `content/diff-client` | Content script | Sends the `diff` message and returns text or a typed error |
| `ui/*` | Content script | Shadow DOM host, dialog, diff renderer, consent prompt, live region |
| `options/*` | Options page | Settings UI, provider CRUD, permission requests, test connection, cache clearing |
| `shared/*` | All | Settings schema and defaults, storage helpers, message types, constants |

Dependency direction: `ui` and `content` depend on `core`, `ai`, `shared`;
`core` depends on nothing. `background` depends on `shared` and `ai/schema`.
The content script never imports adapter code, and never holds keys.

### 6.2 Data flow and trust boundaries

```text
github.com page (untrusted content) --> content script (isolated world)
   --> .diff (github.com, user session)        [boundary 1: GitHub data is untrusted]
   --> core/* (local, pure)
   --> port --> service worker                 [boundary 2: content script is semi-trusted]
        --> consent check, permission check, key lookup
        --> provider origin (HTTPS)            [boundary 3: external, user-configured]
```

### 6.3 File map

```text
ENGINEERING.md            This specification
README.md  AGENTS.md  HANDOFF.md  CHANGELOG.md
package.json  package-lock.json  .nvmrc  tsconfig.json
eslint.config.js  .prettierrc.json  vite.config.ts  vitest.config.ts
playwright.config.ts
agents/                   Project copies of the routed topic files
src/manifest.json         Manifest source (copied to dist)
src/icons/icon-*.png      Extension icons, rendered from assets/icon.svg
assets/icon.svg           Icon source: a diff page under a magnifying glass
src/core/diff-parse.ts    Unified diff parser
src/core/languages.ts     Language table: comments, strings, flags, import specs
src/core/lexer.ts         Tokenizer with incomplete detection
src/core/normalize.ts     Level 1 and 2 normalization
src/core/imports.ts       Import statement segmentation per language style
src/core/filters.ts       Filter switches and defaults
src/core/classify.ts      Block classification and precedence
src/core/moves.ts         Cross-block move detection
src/core/blocks.ts        Change blocks, section grouping and context
src/core/analyze.ts       Parsed diff to sections, listings, and counts
src/core/summary.ts       Summary line formatting
src/core/redact.ts        Secret redaction
src/core/hash.ts          SHA-256 helpers (WebCrypto)
src/ai/orchestrator.ts    Batching, concurrency, cache, cancel
src/ai/prompt.ts          System and user prompt builders, promptVersion
src/ai/schema.ts          zod schemas and JSON Schema export
src/background/cache.ts   LRU explanation cache and its IndexedDB store (worker)
src/background/explain.ts `llm` port: explain, cancel, ping; consent and permission checks
src/background/retry.ts   Retry with backoff and Retry-After
src/content/llm-client.ts Port client with keep-alive ping and cancel
src/content/cache-client.ts  cacheGet and cachePut messages
src/content/explain-setup.ts  Builds the explain controller for the active provider
src/core/glob.ts          Glob matching for excludeGlobs
src/shared/exclude-globs.ts  Default excludeGlobs
src/shared/page-settings.ts  Settings subset for the page, without zod
src/ui/inline.ts          Backtick code spans from model text, as DOM nodes
src/background/service-worker.ts   Message listeners and storage access level
src/background/admin.ts   Settings, provider, key, and test-connection messages
src/background/llm.ts     Provider request, timeout, error mapping, json_schema fallback
src/background/adapters/types.ts  Adapter interface and request types
src/background/adapters/anthropic.ts
src/background/adapters/openai-compatible.ts
src/background/errors.ts  Error mapping to codes and messages
src/content/settings-client.ts  Asks the worker for filters and context lines
src/options/fields.ts, provider-form.ts, settings-form.ts, options.css  Settings page parts
src/content/index.ts      Entry point
src/content/page.ts       Route and button handling
src/background/diff-fetch.ts  .diff fetch, size cap, error mapping
src/content/diff-client.ts  diff message client
src/ui/dialog.ts          Dialog host and layout
src/ui/render-diff.ts     Mini-diff renderer
src/shared/consent.ts     Repository consent, one-time grants, and the decision the worker enforces
src/shared/log.ts         Allow-listed logging helper
src/content/consent-client.ts  consentStatus, setConsent, endConsent messages
src/ui/dialog.ts          (consent prompt and payload preview are part of the dialog)
src/ui/styles.css         Dialog styles, inlined at build
src/options/options.html  Settings page
src/options/options.ts    Settings logic
src/shared/settings.ts    Schema, defaults, validation
src/shared/storage.ts     Storage and secrets access
src/shared/messages.ts    Message types
src/shared/route.ts       Pull request route parsing, .diff URL, route validation
src/shared/errors.ts      Diff error codes and user-visible messages
src/background/handle-message.ts  Validates sender and message, answers `diff`
src/content/load.ts       Fetch, parse, analyze, and build GitHub links for the dialog
src/ui/dom.ts             Text-only element builder
src/env.d.ts              Build-time constant and CSS import types
playwright.config.ts      Playwright configuration
tests/e2e/fake-github.ts  Local HTTPS stand-in for GitHub and its diff host
tests/unit/**             Vitest unit tests
tests/fixtures/**         Diff fixtures, golden outputs
tests/e2e/**              Playwright tests
.github/workflows/ci.yml  CI
```

## 7. Security and privacy model

### 7.1 Assets and threats

| Asset | Threat | Mitigation |
| --- | --- | --- |
| Private source code | Sent to an unintended or untrusted destination | Consent per repo, origin allowlist via optional host permissions, CSP `connect-src`, preview, redaction, excludes |
| Provider API keys | Read by page scripts or other extensions, leaked in logs or exports | Worker-only access, `TRUSTED_CONTEXTS`, masked UI, excluded from export, no logging, optional session-only persistence |
| User's GitHub session | Abuse of `credentials: "include"` | Fetch only the PR's own `.diff` URL, read-only GET, constructed from the validated route |
| Diff correctness | Hidden material change | Fail-safe rules, transparency toggle, fixtures with adversarial cases |
| Extension UI | XSS via model or PR content | Render only text nodes, no `innerHTML`, closed Shadow DOM, CSP |
| Model behavior | Prompt injection from code, comments, or PR text | Section 7.3 |

### 7.2 Consent flow

With `consentMode: "allow"` code is sent without asking; with `deny` the dialog
shows "AI explanations are disabled in settings." and sends nothing. With `ask`
(the default), after the plan is built locally and only when at least one
request would be sent (cached results need no consent), the dialog shows a
prompt with the exact text:

"Send code from {owner}/{repo} to {providerName} ({host})? Secrets are
redacted automatically, but redaction is not guaranteed."

The prompt also shows the estimate (REQ-AI-8) and an expandable "Preview
payload" with the exact redacted system prompt and request texts that would be
sent (the first 30,000 characters). Buttons: "Send once", "Always for this
repo", "Cancel". Focus moves to "Send once". Agreeing counts as the explicit
confirmation of the estimate. "Cancel" sends nothing and offers "Explain more".

- "Always for this repo" writes `repoConsent` (`storage.local`); the options
  page lists these under "Repositories" with a Remove button.
- "Send once" writes a grant in `storage.session`, keyed by the sender's tab,
  the dialog's random id, and the repository, so another tab or dialog is asked
  on its own. The dialog ends it when it closes or is disposed (tracked apart
  from the run controller) and it lapses after 15 minutes.
- When "Redact secrets before sending" is off, the prompt says the original
  code, including any secrets, will be sent instead of promising redaction.
- The approval is bound to the provider's endpoint: the dialog sends a SHA-256
  fingerprint of the URL it showed, and the worker refuses a changed endpoint
  with `endpoint_changed`.
- Cached explanations and "Excluded from AI" markers show even when sending is
  disabled; only pending network work is blocked.

The service worker enforces consent on every `explain` message (the content
script is not trusted to have checked): `allow` passes, `deny` blocks, and `ask`
passes only for a stored `allow` decision or a live one-time grant. A stored
`deny` for a repository blocks with `no_consent`. Removing a repository
decision in settings does not change Privacy: under "Always allow" the
repository is still sent, and the options page says so.

### 7.3 Prompt injection hardening

Untrusted text can instruct the model. Mitigations: the system prompt declares
the message to be data; the model has only one forced function; the output is
schema-validated and length-capped; output is only ever rendered as text; the
explanation cannot change which sections are shown (REQ-AI-2); and no secrets
or other repository content are placed in the prompt, so a successful injection
can at worst produce a misleading explanation. The UI labels explanations as
AI-generated so reviewers know to verify.

### 7.4 Permissions

Required: `storage`, hosts `https://github.com/*` and
`https://patch-diff.githubusercontent.com/*` (the diff redirect target). Optional hosts are requested
only when saving a provider, one origin at a time (`chrome.permissions.request`
with the provider's origin), and can be revoked on the options page. The CSP
`connect-src` allows `https:` and localhost as a ceiling; the real boundary is
the host permission, since the worker cannot fetch an origin without it.

## 8. Error handling and logging

All errors are mapped to a code, a user-visible message, and whether a retry
action is offered. None is fatal to the page; the dialog stays usable.

| Condition | Code | Message shown |
| --- | --- | --- |
| `.diff` 401, 403, 404, login redirect | `github_access` | "Could not load this pull request's diff. Sign in to GitHub and check you have access, then try again." |
| `.diff` network failure | `github_network` | "Could not reach GitHub. Check your connection and try again." |
| `.diff` other HTTP error (429, 5xx) | `github_server` | "GitHub returned an error (status {status}). Try again later." |
| Parse failure | `parse` | "The diff could not be read. Showing no focused diff." (file listed raw) |
| No provider configured | `no_provider` | "No AI provider is configured. Open settings to add one." Focused diff still shown |
| Optional site revoked after the page opened | `site_not_allowed` | "The extension is no longer allowed on this site. Reload the page, or allow it in the extension's settings." |
| Origin not granted | `no_permission` | "Permission needed for {host}. Open settings and re-save the provider." |
| Endpoint changed after approval | `endpoint_changed` | "The address of {provider} changed after you approved sending. Close and reopen this dialog to review it." |
| Consent missing or denied | `no_consent` | "AI explanations are disabled for this repository." (a repository decision), or "AI explanations are disabled in settings." (Privacy set to never send) |
| 401 or 403 from provider | `auth` | "{providerName} rejected the API key." For a local host (`localhost`, `127.0.0.1`, `[::1]`): "{providerName} ({host}) refused the request (status N). If a key is required, check it. For Ollama, restart it with OLLAMA_ORIGINS=chrome-extension://* so it accepts this extension." |
| 429 | `rate_limit` | "{providerName} is rate limiting requests. Retrying..." then "Rate limit reached. Try again later." |
| 400, 402, or 429 whose body says the account is out of credit (`insufficient_quota`, "exceeded your current quota", "credit balance is too low") | `quota` | "{providerName} says the account is out of credit or over its spending limit. Check the plan and billing at the provider, then try again." Not retried; it stops the run |
| Timeout | `timeout` | "{providerName} did not respond in time." |
| `fetch` TypeError | `network` | "Could not reach {host}. Check the URL, your network or proxy, and the certificate." |
| Other 4xx from provider (bad model name or URL) | `bad_request` | "{providerName} rejected the request (status {status}). Check the model name and base URL." |
| Invalid model output after repair | `bad_output` | "Explanation unavailable." |
| 5xx | `server` | "{providerName} returned a server error." |
| User cancel | `cancelled` | none |
| No reply from the service worker (extension reloaded) | `extension_reloaded` | "The extension was reloaded. Refresh this page and try again." |

Logging uses a `log(level, code, context)` helper that accepts only a fixed
allow-list of context keys (code, provider id, status, durationMs); anything
else is dropped. Default level `warn`. Messages never include keys, URLs with
credentials, code, or prompts (REQ-SEC-8). There are no exit codes.

## 9. Technology and dependencies

- Language: TypeScript, `strict` on, no `any` without a justified
  `eslint-disable`; `catch (e: unknown)`; named exports; `as const` objects in
  place of enums (`typescript.md`).
- Runtime target: Chrome 120+, ES2022 modules. Node for tooling is the current
  LTS, pinned in `.nvmrc`.
- Package manager: npm with committed `package-lock.json`.
- All dependencies are pinned to exact versions in `package.json` (no ranges)
  with a committed `package-lock.json`, and `npm audit --omit=dev` runs in CI
  (`dependencies.md`). Node is `>=24` (`engines`), CI uses `.nvmrc` (24, LTS).

Pinned at M0 and M1 (2026-12-17):

| Package | Version | Scope | Reason |
| --- | --- | --- | --- |
| `typescript` | 6.0.3 | dev | Type checking. 7.x is not used because `typescript-eslint` 8.76.0 supports `>=4.8.4 <6.1.0` |
| `vite` | 8.4.4 | dev | Multi-entry build (service worker, content script, options page). No `crxjs` (D-7) |
| `vitest` | 5.1.2 | dev | Unit tests, matches Vite |
| `eslint`, `@eslint/js` | 10.17.0, 10.0.1 | dev | Lint |
| `typescript-eslint` | 8.76.0 | dev | TypeScript lint rules |
| `globals` | 17.15.0 | dev | Environment globals for lint |
| `prettier` | 3.10.3 | dev | Formatter |
| `markdownlint-cli2` | 0.24.2 | dev | Markdown lint (`markdown.md`) |
| `@types/chrome`, `@types/node` | 0.3.10, 26.6.12 | dev | Extension API and test-time Node types |
| `@playwright/test` | 1.66.0 | dev | End-to-end tests with the built extension loaded (M1) |
| `@axe-core/playwright` | 4.14.1 | dev | Automated accessibility checks in those tests (M1) |
| `zod` | 4.6.7 | runtime | Validation of settings, messages, and (M4) model output per `typescript.md` (M3) |

There is no UI framework and no diff library: the parser and lexer are small,
pure, and fully tested here, and the runtime bundle stays dependency-light
(supply chain, `dependencies.md`).

## 10. Build, run, test, and release

### 10.1 Commands (npm scripts)

| Script | Action |
| --- | --- |
| `npm run build` | Typecheck, then bundle to `dist/` |
| `npm run dev` | Watch build; reload the unpacked extension manually |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | `eslint . --max-warnings 0` |
| `npm run format:check` | `prettier --check .` |
| `npm test` | Vitest unit tests |
| `npm run build:e2e` | Typecheck, then build `dist-e2e/`, identical except shadow roots are open so tests can query them |
| `npm run test:e2e` | `build:e2e`, then Playwright with `dist-e2e/` loaded |
| `npm run lint:md` | `markdownlint-cli2` over all Markdown except `node_modules`, `.git`, and generated test and build output |
| `npm run icons` | Render `assets/icon.svg` to `src/icons/icon-{16,32,48,128}.png` (needs `rsvg-convert`) |
| `npm run package` | Zip `dist/` to `github-focused-diff-<version>.zip` |
| `npm run changelog:status` | Print merge commits (UTC time, hash, subject) that `CHANGELOG.md` must not record |

The `Makefile` wraps these scripts and follows `agents/makefile.md`. Run `make`
for the target list. Main targets:

| Target | Action |
| --- | --- |
| `make deps` | `npm ci` when `package-lock.json` changed |
| `make check` | Typecheck, lint, format check, and unit tests |
| `make test/e2e` | Build `dist-e2e/`, then Playwright (`make deps/browsers` first) |
| `make release/package` | Build and zip to `artifacts/github-focused-diff-<version>.zip` |
| `make test/package` | Package, unzip into a fresh browser profile, and check the manifest, the worker, the settings page, and the page button |
| `make release/verify` | Package, write the SHA-256 checksum, and verify it |
| `make libs-version` | List runtime dependency names and versions |
| `make sbom` | CycloneDX 1.6 SBOM of runtime dependencies in `artifacts/sbom/` |
| `make ci/all` | The CI steps in order (`ci/deps`, `ci/lint`, `ci/test`, `ci/build`, `ci/package`) |

Cleanup, least to most destructive:

| Target | Removes | Confirmation |
| --- | --- | --- |
| `make clean` | `dist/`, `dist-e2e/`, `artifacts/` (with the SBOM), `test-results/`, `playwright-report/`, `coverage/` | None |
| `make distclean` | What `clean` removes, plus `node_modules/` and `.eslintcache` | None |
| `make purge` | What `distclean` removes, plus the Playwright browser installed for this project | `CONFIRM=yes` |

Every removal is preceded by `scripts/safe-path.sh`, which refuses an empty,
absolute, `~`, parent-relative, whitespace or glob path and any path that holds
a file tracked by git, so an overridden `ARTIFACT_DIR` or `SBOM_DIR` cannot
delete anything outside the build outputs. `purge` prints what it removes and
checks `CONFIRM` before it touches anything. Cleaning twice succeeds.

Load the unpacked extension from `dist/` at `chrome://extensions`.

### 10.2 CI

The workflow `.github/workflows/ci.yml` is manual by default (`githubactions.md`):
it always supports `workflow_dispatch`, and the `push` and `pull_request`
triggers only run when the repository variable `AUTO_CI` is `true`. The owner
has set it to `true`; unsetting it returns the workflow to manual runs. A run
runs `make ci/all`: install with `npm ci`, format check, typecheck, lint,
Markdown lint, unit and end-to-end tests, build, `npm audit --omit=dev`,
package, checksum, SBOM, zip verification, and an install of the zip on a fresh
browser profile (`tests/e2e/package.spec.ts`). Third-party actions are pinned by commit SHA, workflow permissions are
`contents: read`, stale runs are cancelled, and the job has a timeout. Dependabot
proposes weekly npm and action updates. `artifacts/` (zip, checksum, SBOM) is
uploaded as a build artifact.

The workflow `.github/workflows/codeql.yml` runs GitHub's CodeQL static analysis
on the TypeScript source (`javascript-typescript`, no build, the
`security-extended` queries). It is off unless the repository variable `CODEQL`
is `true`, so a repository without code scanning keeps green builds: it runs by
hand always, and on push, pull request, and a weekly schedule when `CODEQL` is
`true`. Its actions are pinned by commit SHA, and only its job holds
`security-events: write`, to upload alerts to the repository's code scanning.
Code scanning must be enabled for the upload to succeed; a private repository
needs GitHub Code Security.

The workflow `.github/workflows/release.yml` runs when a tag `vMAJOR.MINOR.PATCH`
is pushed, or by hand for an existing tag. It checks that the tag equals the
`package.json` version, builds once with `make ci/all`, and a second job with
`contents: write` (the only one) publishes a GitHub release holding the zip, its
SHA-256, and the SBOM. The notes record the tag, the checksum, install steps, and
rollback (load the previous zip). It never runs for pull requests.

### 10.3 Delivery milestones

One pull request per milestone (`git.md`). Each ends with a changelog entry and
updated handoff.

| Milestone | Content | Exit criteria |
| --- | --- | --- |
| M0 | Scaffold: TypeScript, Vite, lint, test, CI, `AGENTS.md` and `agents/`, README, HANDOFF, CHANGELOG | CI green on an empty extension that loads |
| M1 | Page integration, `.diff` fetch, parser, dialog with unfiltered sections | REQ-PAGE-*, REQ-DIFF-1..6 |
| M2 | Lexer, normalization, classifiers, moves, transparency toggle | REQ-FILT-* with fixtures |
| M3 | Settings, provider adapters, permissions, test connection, spike for the Anthropic header | REQ-PROV-*, REQ-CFG-*, REQ-SEC-4, -5 |
| M4 | Orchestrator, prompt, batching, cache, progressive explanations, with redaction and excludes (moved up from M5 so no code is sent unprotected); code is sent only when consent is "Always allow" | REQ-AI-*, REQ-SEC-2, -3 |
| M5 | Per-repository consent prompt and payload preview, allow-listed logging, static hardening tests, accessibility pass | REQ-SEC-1, REQ-SEC-7, -8, REQ-A11Y-* |
| M6 | Packaging, release workflow, docs | Zip installs cleanly on a fresh profile |

### 10.4 Distribution

Private repository, so version 1 is delivered as the release zip for "Load
unpacked" (install, update, and rollback steps are in `README.md`). A private or unlisted Chrome Web Store listing, or enterprise
force-install through Chrome policy, is the next step if wider use is wanted
(release guidance in `release.md` applies then).

## 11. Verification plan

### 11.1 Acceptance criteria mapped to tests

| Requirements | Verification |
| --- | --- |
| REQ-PAGE-1..3, 6 | Playwright against saved PR page fixtures; Turbo navigation simulated |
| REQ-PAGE-4, 5 | Unit tests of fetch URL construction; mocked 401/404/redirect |
| REQ-DIFF-1..6 | Parser fixtures: renames, quoted paths, binary, mode change, no-newline, multi-hunk |
| REQ-FILT-1..3 | Golden tests per language (ts, js, json, css, py, yaml, go, java, rs): formatting pairs that must hide and semantic pairs that must show |
| REQ-FILT-4, 5 | Fixtures: 100 percent rename; moved function across files; near-miss move (one token changed) that must remain material |
| REQ-FILT-6, 8 | Truncated-comment and unterminated-string blocks; Python re-indent shown as material |
| REQ-FILT-9 | Property test: classification is stable under repeated runs and CRLF conversion |
| REQ-AI-1..9 | Adapter tests with mocked `fetch`: schema failure then repair, missing ids, 429 with `Retry-After`, cancel mid-flight, cache hit |
| REQ-PROV-1..6 | Adapter contract tests for both request shapes; JSON-schema fallback; validation table cases |
| REQ-UI-*, REQ-A11Y-* | Playwright plus axe: no violations, keyboard-only walkthrough, focus return, live region text, light and dark contrast |
| REQ-CFG-* | Schema tests: defaults, partial-invalid fallback, import and export without keys |
| REQ-SEC-1..3 | Service worker tests: `explain` without consent rejected even if sent directly; excluded file never in a payload |
| REQ-SEC-4, 5, 8 | Test that content-script context cannot read `secrets`; export and log snapshots contain no key |
| REQ-SEC-2 | Redaction table tests with positive and negative samples |
| REQ-PERF-1 | Benchmark test on a synthetic 100-file diff with a generous threshold |

Adversarial cases that must be in the fixtures: a change of `==` to `===`; a
semicolon added mid-line inside `for (;;)`; a string quote change that alters an
escape; a comment whose only change is inside a block that also contains code; a
reorder of `import` lines that adds a side-effect import; a deleted and a
re-added function that differ by one token.

### 11.1.1 End-to-end environment

Playwright launches Chromium with the extension from `dist-e2e/` and these
flags: `--host-resolver-rules` mapping `github.com` and
`patch-diff.githubusercontent.com` to a local HTTPS server,
`--ignore-certificate-errors` for its self-signed certificate (generated with
`openssl`), and `--no-proxy-server`, because a system or corporate proxy would
bypass the host mapping and send the browser to the real site. The server
reproduces the production redirect from `.diff` to the second host, sends no
CORS headers there, and treats a missing `user_session=1` cookie as signed out.
The test cookie is `SameSite=Lax`, so a passing run also shows that the service
worker's request carries such cookies. This is evidence from a local stand-in. The
owner also confirmed the same behavior manually on a private repository on
2026-12-17.

Settings tests use a local HTTP stand-in for a provider (`fake-provider.ts`).
Playwright cannot answer Chrome's permission prompt, so the `--e2e` build adds
`http://127.0.0.1/*` and `http://localhost/*` to `host_permissions` of
`dist-e2e/manifest.json`; the shipped manifest keeps them optional and the
manifest spec test still reads `src/manifest.json`. One test reads
`chrome.storage.local` from the content script's isolated world over the Chrome
DevTools Protocol and shows that the read is denied; it fails if the access
level is removed.

### 11.2 Realistic data

Run the focused diff over saved `.diff` files from a small set of real public
pull requests in TypeScript, Python, Go, and Java repositories, including a
formatter-only PR (expect nearly everything hidden) and a refactor PR (expect
moves detected). Review output by hand against the GitHub UI for missed
material changes. Results go in `CHANGELOG.md`.

### 11.3 Spec-drift tests

Tests read this file and fail when the quoted text drifts from the code: the
manifest block (3.4), the default settings and `excludeGlobs` (3.1), the limits
table (3.3), the summary line format (4.4), the error messages table (8), and
the worked example (5.8), which is also run as a fixture. To show the test can
fail, alter one quoted value in this file, confirm failure, and restore it.

### 11.4 Coverage

`core/*` MUST have at least 90 percent line and branch coverage. Overall
coverage is reported, not gated. Flaky tests are defects, quarantined only with
an owner and removal plan.

## 12. Decisions

**D-1: Fetch the PR `.diff` with the user's session.** Context: need the full
diff reliably. Choice: GET of `<pr>.diff` from the service worker, which follows GitHub's redirect to `patch-diff.githubusercontent.com`.
Rationale: no token to store, works for private repos the user can open, full
git-format with rename metadata, no dependence on lazy-loaded DOM. Rejected: DOM
scraping (brittle, partial for large diffs); REST files API (needs a PAT for
private repos, `patch` truncated for large files); fetching from the content
script (the redirect target sends no CORS headers, so the response is unreadable
there). Consequences: one more required host permission; the user's session
cookies reaching github.com from the worker was confirmed by the owner on a
private repository on 2026-12-17; very large PRs may hit GitHub's own diff limits (REQ-DIFF-5); a PAT-based API fallback is a
possible later addition.

**D-2: Deterministic filtering, then AI explains only.** Choice: hybrid, local
rules decide visibility, the model writes explanations. Rationale: repeatable,
free, fast, testable, private (no code needed to decide what to hide), and the
AI cannot hide a change. Rejected: asking the model to classify materiality
(slow, costly, non-deterministic, and exposes more code). Consequences: the
filter is limited to what lexical rules can prove (D-3).

**D-3: Token-stream normalization instead of ASTs.** Choice: a small
per-language lexer. Rationale: language-agnostic coverage with one mechanism,
no WASM parsers, small bundle, simple review. Rejected for v1: tree-sitter
(better semantic equivalence, larger and a heavier supply chain).
Consequences: fewer hides than an AST approach, never wrong in the unsafe
direction. Revisit if hide rates disappoint.

**D-4: Two adapters, user-defined base URLs.** Choice: native Anthropic plus one
OpenAI-compatible adapter. Rationale: the Chat Completions shape is the de facto
standard that covers OpenAI, Azure OpenAI, OpenRouter, Ollama, LM Studio, and
gateways; Anthropic's native API gives reliable forced-tool structured output.
Rejected: one adapter per vendor; Bedrock or Vertex adapters (request signing
needs credentials that do not belong in a browser; reachable through a gateway).
Consequences: adding a vendor with a different wire format means a new adapter.

**D-5: The service worker is the only network and key boundary (GitHub diff
fetch and provider calls), over a long-lived port for AI traffic.** Rationale: keeps keys out of content scripts; a port with
20 s pings keeps the worker alive through slow responses (workers are suspended
when idle). The orchestration lives in the content script so the worker stays a
thin proxy. Rejected: calling providers from the content script (exposes keys,
and page CSP and CORS apply); offscreen document (unneeded complexity).

**D-6: Native `<dialog>` in a closed Shadow DOM, no UI framework.** Rationale:
free focus trap, Escape, inert background, top-layer rendering; style isolation
from GitHub; minimal dependencies. Rejected: React or Lit (dependency weight for
one dialog and one settings page).

**D-7: Vite multi-entry build without `crxjs`.** Rationale: the plugin's
maintenance and MV3 behavior have been uneven, and our needs (three entries and
a manifest copy) are small. Consequences: manual reload during development.

**D-8: Classify per change block, not per line or token.** Rationale: simple,
explainable, safe. A block that mixes reformatting with a real change is shown
whole. Rejected for v1: intra-block token diffing that hides the reformatted
part (more hiding, more risk and UI complexity).

**D-9: Show when in doubt.** Any lexer incompleteness, unknown language beyond
whitespace rules, or exception yields a visible block. Hidden content is always
recoverable (REQ-FILT-7).

**D-10: The focused diff renders without AI; explanations are progressive.**
Rationale: usable immediately, usable offline from providers, and AI failure is
isolated.

**D-11: Consent per repository, default `ask`.** Confirmed by owner. Rationale: the
sensitive case is private work code reaching third parties. Rejected: global
opt-in only (too coarse), none (the owner chose "any provider, with
safeguards").

**D-12: No backend and no telemetry.** Rationale: privacy, nothing to operate,
no data to protect on our side.

**D-13: The cache stores explanations, not code.** Key is a hash of normalized
section text, so it is shared across PRs and cannot be inverted to code.

**D-14: `github.com` only, with a host abstraction.** Choice: owner decision. Superseded in part by D-20, which adds GitLab and Bitbucket Cloud.
All GitHub URLs are built by one `githubHosts` helper so configurable
GitHub Enterprise hosts (optional host permission plus dynamic content-script
registration) can be added without redesign.

**D-15: Key persistence is `persistent` by default, with a per-provider
"Remember API key" opt-out (`session`).** Confirmed by owner. Rationale: convenience by default, with a stricter option for users
who dislike keys at rest. Rejected: passphrase encryption of stored keys in v1
(a passphrase prompt each session approximates `session` persistence with more
UI, and local malware can still read memory).

**D-16: Product name "GitHub Focused Diff".** Chosen by owner. The dialog
button keeps the label "TL;DR".

**D-17: Chrome 120 minimum.** Confirmed by owner. Gives `storage.session`,
`setAccessLevel`, and mature MV3 service worker behavior.

**D-18: Comment-only hiding is on by default, with the transparency toggle.**
Choice: owner decision. Consequence: reviewers who rely on comment changes (for
example a changed warning) can disable the filter, and hidden comment changes
are always one click away. The category count in the summary line keeps them
visible as a fact.

**D-19: Account sign-in (H-12) is researched, not built; it is not feasible for
Anthropic and blocked for OpenAI.** Context: the owner wants no long-lived
secret on the device and supplied the vendors' sign-in documents. Findings
(read 2026-12-18; the OpenAI endpoint and header details come from two linked
sub-pages whose text was only partly retrieved verbatim, so confirm them before
building):

- Anthropic ("Sign in with Claude", Team and Enterprise article): identity only
  (a stable app ID, name, and verified email). The documents state that the app
  "can't use Claude for you, use your plan, or bill you through Claude." They
  describe no protocol, endpoints, scopes, or redirect rules. A separate
  "Use your Claude Platform account in a third-party app" article is linked and
  was not read. Owners of Team and Enterprise organizations cannot limit or
  see these sign-ins.
- OpenAI ("Sign in with ChatGPT"): OpenID Connect authorization code with PKCE
  (`S256`), no client secret, client registered dynamically
  (`client_id=dynamic_agent_client`). Plan usage needs the scopes `openid profile
  email offline_access resource.invoke chatgpt.tokens.use.direct` and the
  resource `https://api.openai.com/v1`. Endpoints: authorize
  `https://auth.openai.com/api/accounts/authorize`, token
  `https://auth.openai.com/api/accounts/oauth/token`. Inference is the public
  Responses API with `Authorization: Bearer` and `store: false`, `stream: true`
  required; plan-limit errors can arrive mid-stream. Access tokens in the sample
  last 3600 s with a rotating refresh token.
- Eligibility: ChatGPT Plus and Pro users; plan usage is offered for open-source
  projects, personal projects that run locally, and selected private apps, with a
  waitlist for paid or hosted apps. Whether a browser extension qualifies is not
  stated.
- Redirect: only an HTTP loopback address `127.0.0.1` with a fixed path
  (example `http://127.0.0.1:1455/auth/callback`) is documented. An MV3 service
  worker cannot listen on a port, and `https://<extension-id>.chromiumapp.org/`
  (what `chrome.identity.launchWebAuthFlow` uses) is not mentioned either way.

Choice: do not build now, and account sign-in is not on the roadmap; reopen it
only if a vendor offers a sign-in that an extension may use. Rationale: Anthropic offers nothing that replaces an
API key; for OpenAI the documented redirect cannot be received by an extension
without a local helper program (which this project rules out: no backend, no
native component), and eligibility is unconfirmed. Consequences: keys remain the
only credential. The existing "Remember API key on this device" opt-out keeps a
key in `storage.session` only, so nothing persists past the browser session.
If OpenAI confirms that an extension may register and accepts the
`chromiumapp.org` redirect, the work is: a `chrome.identity` sign-in on the
options page, token storage in `secrets` (session by default) with refresh in the
worker, a Responses API adapter with streaming (the current adapters do not
stream), model listing from `/v1/models`, and mapping the two plan-limit codes
to the section 8 messages. Rejected: a loopback helper or native messaging host
(violates the architecture), and scraping ChatGPT's own backend endpoints (the
documents forbid it).

Alternatives considered and rejected for D-19:

- **A hosted backend** that signs users in (for example with
  `chrome.identity.launchWebAuthFlow`) and holds one provider key. It gives a
  sign-in experience, but the service would see every user's code, pay for
  and meter their usage, and need abuse controls. That contradicts "no
  telemetry, no backend" (section 1) and the per-repository consent model.
- **Cloud-account credentials** (AWS Bedrock with SigV4, Google Vertex AI with
  Google credentials). They suit an organization's own deployment but still
  involve stored or refreshed credentials, need provider-specific signing, and
  add adapters for a narrow audience. They can be revisited as new provider
  kinds, not as a way to avoid keys.
- **Reusing another product's tokens** (Claude Code's or claude.ai session
  tokens or cookies). Not offered to third-party apps, against the terms, and
  liable to break without notice.

Accepted by the owner on 2026-12-18. Decision for now: the user supplies an API key. The options page offers two
ways to keep it, chosen per provider by "Remember API key on this device":
persistent in `storage.local` (survives restarts) or session-only in
`storage.session` (cleared when the browser closes). Both are held in the
extension's own storage, restricted to the worker and options page, never
exported, and never sent anywhere except to the provider's own address. This is
isolation from web pages and other extensions, not encryption at rest:
Chrome gives extensions no operating-system keychain, so the profile directory
holds a persistent key in readable form, and the field's help text says so. Never embed a project key in the extension.

**D-20: GitLab and Bitbucket Cloud are added behind a forge abstraction
(accepted 2026-12-22; supersedes the "GitHub only" part of D-14 and the
GitLab and Bitbucket non-goal).** The owner asked for both. Status: F1 and F2
(GitLab) are built; Bitbucket (F3) waits for the diff-access check.

Scope of the first version of this feature: `gitlab.com` and `bitbucket.org`
(cloud). Self-hosted GitLab, Bitbucket Server and Data Center, and GitHub
Enterprise stay out and reuse the same extension point later (optional host
permission plus dynamic content-script registration, as D-14 planned).

Design:

1. **A `Forge` interface**, one implementation per site, holding everything that
   is site-specific: which URLs are a change request page (`parseRoute`), the
   address of its unified diff (`diffUrl`), how to tell a login page from a
   diff (`isLoginRedirect`), the page anchors for the button, how to read the
   title and description, and the id used for consent. The diff parser, filters,
   classifiers, orchestrator, prompts, cache, dialog, and providers are shared
   and MUST NOT mention a forge. `core/*` stays free of `chrome.*` and DOM access.
   GitHub becomes the first implementation with no change in behavior.
2. **The route** gains a `forge` and a path of one or more segments, because
   GitLab projects live in nested groups (`group/subgroup/project`).
   `owner/repo` becomes `namespace` and `project`. The messages, the
   settings, and the validators that today accept exactly two segments are
   widened with tests, and every URL the extension fetches is still rebuilt
   from validated parts (REQ-PAGE-4), never taken from the page.
3. **Consent ids** stay `owner/repo` for GitHub, so existing decisions keep
   working, and are `gitlab.com/<path>` and `bitbucket.org/<workspace>/<repo>`
   for the others, so a project can never collide with a GitHub repository of
   the same name. The cache key already includes provider and content, not the
   site, so it needs no change.
4. **GitLab.** Merge request pages are
   `https://gitlab.com/<path>/-/merge_requests/<iid>` with an optional
   `/diffs`. The diff is `https://gitlab.com/<path>/-/merge_requests/<iid>.diff`,
   fetched by the worker with the user's session, like GitHub's. Risk: GitLab
   limits the size of a rendered diff, so a very large merge request may arrive
   cut; the existing "diff too large" notice covers it.
5. **Bitbucket Cloud.** Pull request pages are
   `https://bitbucket.org/<workspace>/<repo>/pull-requests/<id>` with an
   optional `/diff`. The documented diff endpoint is
   `https://api.bitbucket.org/2.0/repositories/<workspace>/<repo>/pullrequests/<id>/diff`,
   which needs an Authorization header, so the page session may not be enough
   for a private repository. This is the main risk of the whole feature. A
   one-time spike (an owner check in a private workspace) decides between:
   (a) the same-origin endpoint the web app itself uses, if it accepts the
   session; (b) public repositories only; (c) a Bitbucket access token that the
   owner pastes into settings and that is stored and protected like a provider
   key, which adds a second kind of secret and needs its own requirement. The
   extension MUST NOT ship Bitbucket support until one of these is confirmed.
6. **Permissions.** The new hosts are not added to the install-time
   `host_permissions`, because Chrome disables an extension that gains a host
   permission on update until the user re-approves it. They are optional host
   permissions, requested from a button in settings ("Use on GitLab", "Use on
   Bitbucket"), with the content script registered dynamically for the sites
   granted (adds the `scripting` permission, which shows no install warning).
   Revoking removes the registration. Until granted, the extension does
   nothing on those sites.
7. **Page integration.** Button placement and the title and description
   selectors are the least testable part: they depend on each site's markup,
   which changes, and cannot be confirmed from the test harness. Each forge
   gets a fake site in the e2e harness (as `fake-github.ts` does), a fixed-button
   fallback, and an owner confirmation on a real page, recorded in HANDOFF, as
   was done for GitHub.

Milestones (one pull request each, after the owner answers the open questions):

- F1 (built): the `Forge` interface for routes, addresses, the sign-in path, and
  consent ids, with GitHub as the only forge and no change in behavior. The
  page anchors, the title and description readers, nested owner paths, and
  site-neutral diff error names move in F2, when a second site shapes them.
- F2 (built): GitLab (optional host permission, dynamic registration, route,
  diff, anchors, fake site, tests).
- F3: Bitbucket Cloud, after the diff-access spike.

Owner's answers (2026-12-22): `gitlab.com` only for now; the new hosts are
optional permissions granted from settings; for Bitbucket, check first and then
decide (the owner runs the check on a private workspace, and the result picks
(a), (b), or (c)); GitLab first.

GitLab as built: a merge request page (`/<namespace>/<project>/-/merge_requests/<iid>`,
with the namespace of one or more segments, and an optional `/diffs`) is
recognized; the worker fetches `<page>.diff` with the user's session, and a
redirect to `/users/sign_in` means "sign in". A file link is the SHA-1 of the
path on the `/diffs` page, since a line of GitLab's diff is not addressable the
same way. The consent id is `gitlab.com/<namespace>/<project>`. The worker
keeps the content script registered for GitLab exactly while the permission is
held (`chrome.scripting`, synced at install, start-up, and on a permission
change), and settings has "Use on GitLab" and "Stop using on GitLab". The page
anchors are the toolbar of the changes tab (the row that holds the "Expand all
files" button) and the reaction row under the description
(`.js-noteable-awards .awards`), both confirmed on a real page; the header
actions row (`.detail-page-header-actions`) is tried first but was not found
there. The
title and description elements are the long-standing ones and are not yet
confirmed; the button falls back to a fixed corner position, the title falls
back to the tab title, and an unreadable description is simply not sent.

Revoking an optional site takes effect on pages that are already open
(REQ-SEC-1 applies to the site as it does to a provider): unregistering the
content script only stops future injections. So (a) the worker checks the
sender's site permission on every page message, `diff` request, and `explain`
request, and answers `site_not_allowed` once it is gone; (b) each page on an
optional site keeps a `site` port to the worker, and when the permission is
removed the worker tells every such page, which then removes its button and
dialog and cancels its requests; a page that connects after a revocation, or
after a worker restart, is told at once; and (c) permission syncs run one at a
time, so a late older sync can never undo a newer one. A page on GitHub is
unaffected.
