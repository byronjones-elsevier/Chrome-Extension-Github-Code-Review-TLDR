# GitHub Focused Diff

A Chrome extension for GitHub pull requests. It builds a focused diff that shows
only materially relevant changes (formatting, comment-only, import reordering,
and pure moves or renames are hidden but one click away) and adds an
AI-generated explanation to each remaining section, in a dialog on the PR page.

Status: milestones M0 to M6 are built: focused diff, provider settings, AI explanations, consent and redaction, and packaging. Account sign-in (OIDC, "Sign in with Claude or ChatGPT") is not built and is not on the roadmap: the vendors offer extensions no such sign-in (decision D-19 in `ENGINEERING.md`), so you supply an API key, or use the Chrome built-in model or a local server with no key.

![Chrome Extension Github Review TLDR Screenshot](assets/Chrome-Extension-Github-Review-TLDR_Screenshot_Rounded.png)

## Highlights

- Deterministic local filtering; the AI only explains, it never hides changes.
- Bring your own provider: Anthropic, any OpenAI-compatible endpoint (including
  local servers), or Chrome's built-in model, which runs on your device with no
  key.
- Per-repository consent, secret redaction, and path excludes before any code is
  sent to a remote provider. No telemetry, no backend.

## Documents

- [`ENGINEERING.md`](ENGINEERING.md): specification.
- [`HANDOFF.md`](HANDOFF.md): outstanding work.
- [`docs/real-provider-checklist.md`](docs/real-provider-checklist.md): test steps for a real Anthropic or OpenAI key.
- [`CHANGELOG.md`](CHANGELOG.md): history.
- [`AGENTS.md`](AGENTS.md): guidance for AI agents.

## Install

Version 1 is delivered as a zip from the repository's Releases page (private
repository, so it is not on the Chrome Web Store).

1. Download `github-focused-diff-<version>.zip` and its `.sha256`, then check it:
   `shasum -a 256 -c github-focused-diff-<version>.zip.sha256`.
2. Unzip it into a folder you will keep.
3. Open `chrome://extensions`, turn on Developer mode, choose "Load unpacked",
   and select the folder. Chrome 120 or later is required.

To update, unzip the new version over the same folder and press the reload
icon on the extension's card. To roll back, load the previous release's zip.

## Use

1. Open a pull request on github.com and press the **TL;DR** button. The
   focused diff opens in a dialog; hidden changes are one click away.
2. For explanations, open the extension's settings, add a provider (Anthropic or
   an OpenAI-compatible endpoint), and save. Chrome asks you to allow that one
   address. Use "Test connection" to check the key. Or choose "Add Chrome
   built-in model" to use the model inside Chrome: nothing is sent anywhere
   and no key is needed (see below). Explanations are written in your browser's
   language unless you pick another under "Explanation language" in settings.
3. Under the default Privacy setting the dialog asks before sending code from a
   repository: "Send once" (this dialog only), "Always for this repo", or
   "Cancel", with a preview of the exact payload. Secrets are redacted and
   excluded paths are never sent.
4. Turn on "Rank sections by review priority" in settings to have the AI rate
   each section from 1 to 5. The dialog then lists the highest priority first,
   and a "Sort by review priority" button switches back to page order. The
   rating is the model's judgment, made per request, so treat it as a guide for
   where to look first, not a verdict.
5. GitLab: in settings, under "Other sites", choose "Use on GitLab" and approve
   the browser prompt, then reload your GitLab pages. On a gitlab.com merge
   request the TL;DR button appears and works the same way. The extension asks
   for no GitLab access until you do this.
6. After the sections are explained, one more request sends only their
   summaries (not the code) and shows a short overview of the pull request
   above the sections. With ranking on, it also re-rates all sections against
   each other and shows "Why this priority" under each one. Turn it off with
   "Write a pull request overview" in settings.
7. "Copy as Markdown" in the dialog's toolbar copies the explanations, in the
   order shown, with the overview and ratings, for a review comment or notes.
   It contains no code, and nothing is sent anywhere.
8. If explanations fail and the short message is not enough, turn on "Show
   request and reply details for failed explanations" in settings. A failed
   request then adds a collapsed "Show request and response" panel to the
   dialog's activity log. It includes the code that was sent, as in the
   preview; the key is hidden. Test connection shows the same panel without
   the setting.
9. With "Include the pull request description" on, open "Pull request context
   sent with each request" in the dialog to see the title and description
   exactly as they are sent, or why there is none.
10. The bar above the sections shows the latest status. Open "Activity log" below
   it to scroll back through every status line and section error of the run.

Keys stay on your device and are never exported. Nothing is sent anywhere
except to the provider you configure; the Chrome built-in model sends nothing at
all. There is no telemetry.

## Local models

### Chrome built-in model

Chrome 138 or later can run a small model itself (the Prompt API). In settings
choose **Add Chrome built-in model**, then **Test connection**: Chrome downloads
the model once (about 22 GB of free disk space is needed, plus a supported GPU
or 16 GB of RAM) and shows progress. Code never leaves the device, so there is no
permission, key, or consent prompt. Explanations run one
request at a time and asks about two sections per request, so large pull
requests are slow; change that under "Sections per request (built-in AI)"
in settings. Explanations follow the
language setting, but Chrome lists only English, Spanish, French, German, and
Japanese for this model; other languages may come back in English. If Chrome has not
downloaded the model, explaining stops with a message to run Test connection.
It has been verified in Chrome end to end: the model downloads from Test
connection and a pull request is explained. A small model can give plainer
explanations than a hosted one.

### Local servers

No key is needed for a model that runs on your machine, so no code leaves it.
Add a provider of type OpenAI-compatible with an empty key field:

| Server | Base URL |
| --- | --- |
| Ollama | `http://localhost:11434/v1` |
| LM Studio | `http://localhost:1234/v1` |
| llama.cpp `llama-server` | `http://localhost:8080/v1` |

Use the model name the server lists. Verified with Gemma 4 E2B (instruction-tuned)
running locally. Tips:

- Ollama refuses requests from browser extensions unless it is started with
  `OLLAMA_ORIGINS=chrome-extension://*`. A 403 from a local address points to this.
- "Test connection" also checks structured output and reports the format your
  server accepts: JSON schema mode (best), JSON mode only, or prompt only.
  A warning there means explanations are likely to fail with that model.
- Set "Maximum input tokens per request" below the model's context window
  (many local models default to 4,000 to 8,000 tokens) and raise the request
  timeout (up to 300 seconds) for slow hardware.
- The extension asks for strict JSON output, then plain JSON mode, then none,
  stepping down when the server refuses; replies wrapped in a code fence or a
  `<think>` block are accepted. Small models may still return unusable output
  for some sections, which show "Explanation unavailable" with Retry failed.
- A slow model gives no output until it finishes a request. The bar above the
  sections counts the wait ("Waiting for ...: 2 requests open, 42 s so far") and
  the timeout it will stop at, so you can tell it is working.
- Reasoning models spend output tokens thinking; raise "Max output tokens" for
  the provider if explanations come back empty.

## Troubleshooting

- No TL;DR button: reload the PR page; the extension only runs on
  `github.com/OWNER/REPO/pull/NUMBER`.
- "Could not load the diff": sign in to GitHub in the same browser profile; for
  a private repository the diff is fetched with your session.
- "Permission needed for" a host: open settings and save the provider again to
  grant that address.
- Chrome built-in model: "not on this device yet" means the download has not
  happened; run Test connection on it in settings. "Cannot run the built-in
  model" means this Chrome or device does not support it; use another provider.
- A provider error names the cause (rejected key, rate limit, timeout); retry
  from the dialog.

## Develop

Requires Node 24 or later. `make` lists every target.

```bash
make check             # typecheck, lint, format check, unit tests
make deps/browsers     # first run: install the Playwright browser
make test/e2e          # end-to-end tests
make release/verify    # zip to artifacts/, checksum, verify
make test/package      # install that zip on a fresh browser profile
make sbom              # CycloneDX SBOM in artifacts/sbom/
make clean             # remove build outputs; distclean also removes node_modules
```

The equivalent npm scripts are listed in `ENGINEERING.md` section 10.1. To run
the unpacked build, load `dist/` after `make build`.

## License

[MIT](LICENSE)

## AI Notice

- Designed using Spec Driven Development.
- Developed with the Assistance of Claude Code and Github Copilot.
- Reviewed and tested by an experienced software engineer.
 
