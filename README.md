# GitHub Focused Diff

A Chrome extension for GitHub pull requests. It builds a focused diff that shows
only materially relevant changes (formatting, comment-only, import reordering,
and pure moves or renames are hidden but one click away) and adds an
AI-generated explanation to each remaining section, in a dialog on the PR page.

Status: milestones M0 (scaffold) and M1 (button, diff fetch, parser, dialog) are built. Filtering and AI explanations are not built yet.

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

Requires Node 24 or later.

```bash
npm ci
npm run build      # typecheck, then bundle into dist/
npm test           # unit tests
npm run test:e2e   # end-to-end tests (first run: npx playwright install chromium)
npm run package    # zip dist/ for distribution
```

`make` lists equivalent targets (`make check`, `make release/package`,
`make sbom`).

Load the built `dist/` folder at `chrome://extensions` with Developer mode on
and choose "Load unpacked". All scripts are listed in `ENGINEERING.md`
section 10.1.

## License

[MIT](LICENSE)
