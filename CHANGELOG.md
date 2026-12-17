# CHANGELOG

Newest first. Git facts (pull request, merge time, commit ids) are read from git
and are not recorded here.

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
