# Checkpoint E: Delivery and recovery

- Lesson: L20 (questions from L17, slides 54–57)
- Date: 2026-12-02 (replaces the [draft](archive/checkpoint-e.md))
- Owner: project owner
- Project version: [v1.4.0](https://github.com/WafaaBajjouk/Nucleus/releases/tag/v1.4.0) (`8b27121`)

**Claim:** a change to Nucleus can be checked, released and undone on one
computer without losing data. *Owner-run* and
*AI-run* (Claude Code) say who ran each test.

**This release:** launch projects that have no Docker files, after a person
approves the suggested Dockerfile.

## Reproducible artifact

*L17: can someone else get the same result?*

- Source revision: `8b27121`, tag `v1.4.0`
- Build command: `./scripts/package.sh v1.4.0` (owner-run, 2 Dec)
- Artifact identity: `nucleus-1.4.0.tar`, SHA-256
  `d0f05e72853ba0694f65f13f7a593506c5ecffcbfacc51a1860eb98f9ef89bbf`
- Independent run: a Linux copy (Node 22) built a file with the **same SHA-256**
  as the owner's Mac. All 109 + 14 tests and the user checks passed (AI-run, 2 Dec)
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
- Release run: [CI for v1.4.0](https://github.com/WafaaBajjouk/Nucleus/actions/runs/46863409081),
  green in 10 s: tests, build and start of the release file
- Feedback time: 8–24 s on GitHub (25 runs, all green)
- Promotion rule: automatic: CI is green. Human: owner tries it and tags it.
- Was it followed? CI was green at 11:39:50 and the tag was made at 11:39:57.
  The order is right, but the owner's own try of SpendBook is **not recorded**.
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
- Limits: CI checks the release file but does not publish it; users get the source.

## Recovery rehearsal

Command: `node scripts/rehearse-recovery.mjs` (**owner-run** on v1.4.0, 2 Dec)

- Failure injected: the page asks for a script that does not exist
- Detection evidence: `/health` still said **ok**; the user check **failed**
- Decision: roll back. Stored data had not changed, so going back is safe.
- Recovery procedure: stop, return to the good commit, start ([runbook](../runbook.md))
- State and side effects checked: the launched app stayed up; its saved task
  was still there
- User behavior restored: all four user checks passed
- Recovery time and data loss: found in 0.2 s, recovered in 0.3 s; no data lost.
  A script did it, so a person's time to notice and decide is **unknown**.

Owner's terminal: the tag, the release file and the whole practice.

![Owner's terminal on 2 Dec: v1.4.0 tagged, release file built, failure detected, recovered in 0.3 s](evidence/v1.4.0-release-and-recovery.png)

The same output as text (shortened):

```text
good version: 8b27121
broken version: f79aa6e
process health: ok
PASS dashboard opens
FAIL every script the dashboard needs loads
detected after 0.2 s
decision: ROLL BACK (no stored data changed format)
PASS launched app is still up
PASS its data is still there
recovered in 0.3 s
```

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
| v1.4.0 released after green CI | Owner's try of SpendBook | Launch it and note the result |
| Same file on two systems | Running apps on Linux Docker | Not planned |
| A broken rule is stopped locally | A red run on GitHub | One deliberate red pull request |
| Scripted rollback, started by the owner | Rollback by hand | Do it by hand and time it |
| v1.1.1 reads newer data ([D](checkpoint-d.md)) | Use by someone else | Ask one person to try SpendBook |
| Feedback in seconds | A red check blocks a push | Protect `main` |
