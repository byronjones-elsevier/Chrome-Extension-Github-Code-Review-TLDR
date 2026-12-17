# GitHub Focused Diff

A Chrome extension for GitHub pull requests. It builds a focused diff that shows
only materially relevant changes (formatting, comment-only, import reordering,
and pure moves or renames are hidden but one click away) and adds an
AI-generated explanation to each remaining section, in a dialog on the PR page.

Status: design complete, implementation not started.

## Highlights

- Deterministic local filtering; the AI only explains, it never hides changes.
- Bring your own provider: Anthropic or any OpenAI-compatible endpoint, with a
  configurable base URL, model, and API key.
- Per-repository consent, secret redaction, and path excludes before any code is
  sent. No telemetry, no backend.

## Documents

- [`ENGINEERING.md`](ENGINEERING.md): specification.
- [`HANDOFF.md`](HANDOFF.md): outstanding work.
- [`CHANGELOG.md`](CHANGELOG.md): history.
- [`AGENTS.md`](AGENTS.md): guidance for AI agents.

## Build and install

Not available yet. Planned commands are in `ENGINEERING.md` section 10; load the
built `dist/` folder at `chrome://extensions` with Developer mode on.
