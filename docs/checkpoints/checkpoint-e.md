# Checkpoint E: Delivery and recovery

- Lesson: L20 (questions from L17, slides 54–57)
- Date: 2026-12-02 (replaces the [draft](archive/checkpoint-e.md))
- Owner: project owner
- Project version: `161d1fe` plus the change that adds this file

## Reproducible artifact

- Source revision: `161d1fe`
- Build command: `./scripts/package.sh <commit>`
- Artifact identity: `nucleus-1.3.0.tar` with its SHA-256; `/version` shows the commit
- Independent run: on 2 Dec the same commit (`075cf1d`) gave the **same SHA-256
  on macOS and on Linux**, and all checks passed on both (AI-run)
- Declared configuration: Node in `project/.nvmrc`; `PORT`; `NUCLEUS_DOCKER_PATH`
  (optional); base images pinned by digest
- Unverified: another person's computer; Windows; package versions of suggested apps

## CI/CD feedback

**People (L17):** the owner integrates, reviews, answers failures and publishes.
A pipeline file alone is not this process.

- Pipeline: [ci.yml](../../.github/workflows/ci.yml), on every PR and push to `main`
- Steps: checks and tests → build the release file → start it and check it
- Risk-linked gate: user checks on the release file; risk 5 in [C](checkpoint-c.md); owner
- Failure stops: a failed step ends the run, so no checked release file.
  **It does not block a push or a merge: protection of `main` is off** (observed 2 Dec).
- Feedback time: 8–24 s in the last 14 runs. All 24 runs passed, so a red run
  on GitHub has **not** been observed.
- Promotion rule: automated: CI green. Human: the owner tries it, then tags.

## Release and observability

- Strategy: local, opt-in. People choose a Git tag. No public deployment is
  needed for a one-user tool, so no canary.
- Process health signal: `/health`
- User-behaviour signal: user checks (page, its scripts, projects, app list)
- Decision owner: project owner
- Exposure limit: only people who pull; one computer each
- Missing: published tags stop at v1.1.1; newer work is on `main`, untagged

## Recovery rehearsal

Run it: `node scripts/rehearse-recovery.mjs` (needs Docker; works in a copy).

- Failure injected: a page script that does not exist
- Detection: **`/health` said ok.** "Every script the dashboard needs loads" failed.
- Decision: roll back, because no stored data changed format
- Procedure: stop, return to the good commit, start ([runbook](../runbook.md))
- State checked: the launched app stayed up and its saved task was still there
- User behaviour restored: all four user checks passed
- Time: detected in 0.2 s, recovered in 0.3–0.4 s (two runs); data loss: none (AI-run, 2 Dec)
- Limit: scripted, so it leaves out the time a person needs to notice and decide

**What it taught us:** before this, the tests and the smoke check **passed** the
same broken version. The new user check fails it.

## Readiness claim

- Ready for: one developer, on their own macOS or Linux computer
- Not ready for: shared or public use, untrusted code, Windows
- Main residual risk: launched code runs in Docker and is not inspected
- Change after rehearsal: [user-checks.mjs](../../scripts/user-checks.mjs), now in CI
- Next release stop condition: a red check, or a failed rehearsal

| L20: demonstrated | L20: not demonstrated |
|---|---|
| Same file on two systems | A red CI run on GitHub |
| Gate stops a broken file locally | `main` protected |
| Recovery with data kept | Recovery done by a person |
| Older version reads newer data | Use by an outside person |
