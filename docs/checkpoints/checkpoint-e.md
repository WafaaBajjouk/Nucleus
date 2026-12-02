# Checkpoint E: Delivery and recovery

- Lesson: L20 (questions from L17, slides 54–57)
- Date: 2026-12-02 (replaces the [draft](archive/checkpoint-e.md))
- Owner: project owner
- Project version: `069f394`

**Claim:** a change to Nucleus can be checked, released and undone on one
computer without losing data. *AI-run* means Claude Code ran it.

## Reproducible artifact

*L17: can someone else get the same result?*

- Source revision: `069f394`
- Build command: `./scripts/package.sh 069f394`
- Artifact identity: `nucleus-1.3.0.tar`, SHA-256 `c598f364…0a2390da86`
- Independent run: macOS (Node 26.12) and Linux (Node 22.23) built the **same
  file**, and it started and passed all user checks on both (AI-run, 2 Dec)
- Run command: `cd project && npm install && npm start`, then localhost:8000
- Declared configuration: [.nvmrc](../../project/.nvmrc) (Node 22); `PORT`
  (default 8000); `NUCLEUS_DOCKER_PATH` (optional); demo images pinned by digest
- Not verified: another person's computer; Windows

## CI/CD feedback

*L17: who does what, and what is automatic?*

| People | Who | Rule |
|---|---|---|
| Integrate | Owner | Big change: pull request. Small change: `main` |
| Review | Owner | Reads the code that AI wrote |
| Respond to failure | Owner | Fix it before any new work |
| Authorize release | Owner | Green CI and tried in the real app, then tag |

- Pipeline: [ci.yml](../../.github/workflows/ci.yml)
- Trigger: every pull request and every push to `main`
- Automated steps: checks and tests → build the file → start it and check it
- Risk-linked gate: risk 1 in [C](checkpoint-c.md), a project opening folders on
  the computer; gate `check.sh`; owner: project owner
- Failure stops: later steps do not run. Shown (AI-run, 2 Dec): removing that rule
  made `check.sh` fail in 3 s; after the repair it passed in 4 s
- Feedback time: 8–24 s on GitHub (24 runs, all green)
- Promotion rule: automatic: CI is green. Human: owner tries it and tags it.
- Limits: `main` is **not protected**, so a red check does not block a push. No
  red run has been seen on GitHub. No pull request has a review comment.

**A pipeline file alone is not the process:** it runs checks; the owner decides.

## Release and observability

*L17: how does a change reach users, and who decides?*

- Release strategy: a Git tag that people choose to pull. The owner decides.
- Why so simple: one user on one computer. A canary or feature flag would cost
  more than the risk it removes. No public deployment is required.
- Process health signal: `/health`
- User-behavior signal: the page, its scripts, the projects and the app list
  work ([user-checks.mjs](../../scripts/user-checks.mjs))
- Alert or decision owner: project owner; there is no automatic alert
- Exposure limit: only people who pull, each on their own computer
- Limits: the last tag is v1.1.1, so newer work is not released. CI checks the
  release file but does not publish it; users get the source.

## Recovery rehearsal

Command: `node scripts/rehearse-recovery.mjs` (AI-run, 2 Dec)

- Failure injected: the page asks for a script that does not exist
- Detection evidence: `/health` still said **ok**; the user check **failed**
- Decision: roll back. Stored data had not changed, so going back is safe.
- Recovery procedure: stop, return to the good commit, start ([runbook](../runbook.md))
- State and side effects checked: the launched app stayed up; its saved task
  was still there
- User behavior restored: all four user checks passed
- Recovery time and data loss: found in 0.2 s, recovered in 0.3–0.4 s; no data
  lost. A script did it, so a person's time to notice and decide is **unknown**.

**What changed:** before this, all tests and the release check **passed** this
broken version. We added the user check that now fails it.

## Readiness claim

- Ready for: one developer on their own macOS computer, with code they trust
- Not ready for: public or shared use, untrusted code, Windows
- Main residual risk: launched code runs in Docker and nobody inspects it
- Control changed after rehearsal: user checks are part of the release check
- Next release stop condition: any red check, or a failed rehearsal

## Evidence and plans (L20)

| Demonstrated | Not demonstrated | Planned by the owner |
|---|---|---|
| Same file on two systems | Running apps on Linux Docker | Protect `main` |
| A broken rule is stopped locally | A red run on GitHub | One deliberate red pull request |
| Automated rollback, data kept | Rollback by a person | Run it by hand and time it |
| v1.1.1 reads newer data ([D](checkpoint-d.md)) | Use by someone else | Ask one person to try SpendBook |
