---
title: "Project Agent Guidance"
description: "Routes agents to the topic files and living documents for GitHub Focused Diff."
---

# AGENTS.md

GitHub Focused Diff is a Chrome (MV3) extension that shows a focused,
AI-explained diff of a GitHub pull request. This file is authoritative for this
project. Files in `agents/` are snapshots of the global guidance in `~/.agents`;
refresh them when the source changes, and record deliberate modifications below
(none so far).

## Read first

1. This file.
2. [`ENGINEERING.md`](ENGINEERING.md): primary specification and source of truth.
3. [`HANDOFF.md`](HANDOFF.md): outstanding work and where to resume.
4. Newest entries of [`CHANGELOG.md`](CHANGELOG.md): history of all work.

Also see [`README.md`](README.md). None of these may contradict `ENGINEERING.md`.

## Topic Routing

Load the matching file before making decisions or edits in that topic.

| Topic | File to load |
| --- | --- |
| Git, branches, commits, pull requests | [`agents/git.md`](agents/git.md) |
| Source code and general coding practice | [`agents/coding.md`](agents/coding.md) |
| Markdown and documentation | [`agents/markdown.md`](agents/markdown.md) |
| Security and supply chain | [`agents/security.md`](agents/security.md) |
| Tests | [`agents/testing.md`](agents/testing.md) |
| Makefile and build targets | [`agents/makefile.md`](agents/makefile.md) |
| Architecture and decisions | [`agents/architecture.md`](agents/architecture.md) |
| Dependencies | [`agents/dependencies.md`](agents/dependencies.md) |
| Configuration and secrets | [`agents/configuration.md`](agents/configuration.md) |
| Accessibility | [`agents/accessibility.md`](agents/accessibility.md) |
| TypeScript | [`agents/typescript.md`](agents/typescript.md) |
| HTML (options page) | [`agents/html.md`](agents/html.md) |
| TLS and corporate proxy | [`agents/ssl-tls.md`](agents/ssl-tls.md) |

Precedence: language files, then `coding.md`, then other topic files; this
project's conventions override defaults. Never add `TODO` comments or
placeholder logic. Be concise.

## Project rules

- Work project. GitHub owner: `ByronJones-Elsevier`. Repository is private.
- One branch per change; one pull request per milestone in `ENGINEERING.md`
  section 10.3. Pause for the owner to review and merge before starting a
  milestone that could conflict.
- Never commit API keys, real diffs from private repositories, or fixtures
  containing private code.
- `core/*` stays free of `chrome.*` and DOM access.
