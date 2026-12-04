# Checkpoint E: Delivery and recovery

- Owner: **Wafaa Bajjouk**
- Lesson: L20 (questions from L17, slides 54–57)
- Date: 2026-12-02 (old draft in [archive](archive/checkpoint-e.md))
- Project version: [v1.4.0](https://github.com/WafaaBajjouk/Nucleus/releases/tag/v1.4.0) (`8b27121`)

**Claim:** a change to Nucleus can be checked, released and undone on one
computer, without losing data.

**Who ran what:** *owner* = Wafaa Bajjouk; *AI* = Claude Code.

## What is in v1.4.0

**Main feature:** launch projects that have **no Docker files**. Nucleus
suggests a Dockerfile (Node.js, Flask, FastAPI, HTML); it runs only after a
person approves the exact text. SpendBook is a demo without Docker files.

| Also included | |
|---|---|
| Instances | Filter; remove all stopped ones; cancel a launch; see its progress |
| History | Activity list of launches, stops, checks and problems |
| Projects | Update or remove an imported project |
| Pages | Sidebar on every page; CPU and memory charts |
| Safety | A project cannot open folders on the computer (new test) |
| Release | `/version`, release file with SHA-256, user checks, recovery practice |

Full list: [CHANGELOG](../../CHANGELOG.md).

## Reproducible artifact

*Slide 54: versions, configuration, commands, output identity; what was run.*

| Item | Value |
|---|---|
| Source | `8b27121`, tag `v1.4.0` |
| Build | `./scripts/package.sh v1.4.0` (owner, 2 Dec) |
| Artifact | `nucleus-1.4.0.tar`, SHA-256 `d0f05e72…eb98f9ef89bbf` |
| Run | `cd project && npm install && npm start` → localhost:8000 |
| Versions | Node 22 ([.nvmrc](../../project/.nvmrc)); Docker Engine with Compose v2, to launch apps; Git, to add projects. Tested with Docker Engine 29.5.2 (Colima on macOS), Compose 5.6.1 |
| Configuration | `PORT` (default 8000); `NUCLEUS_DOCKER_PATH` (optional, if Docker is not found); demo images pinned by digest |

**Shown:** Linux built a file with the **same SHA-256** as the owner's Mac, and
all checks passed (AI, 2 Dec). Nucleus also ran with no problems on Windows
and on other computers (owner, 4 Dec).

## CI/CD feedback

*Slide 55: people and decisions, plus triggers, checks, artifact and automation.*

| Step | Who | Rule |
|---|---|---|
| Integrate | Owner | Big change: pull request. Small change: `main` |
| Review | Owner | Reads the code AI wrote |
| Respond to failure | Owner | Fix it before new work |
| Release | Owner | CI green, then tag |

- **Pipeline:** [ci.yml](../../.github/workflows/ci.yml), on every pull request and push to `main`
- **Steps:** tests → build the release file → start it and check it
- **Gate tied to a risk:** a project must not open folders on the computer
  (risk 1 in [C](checkpoint-c.md)). Breaking that rule made `check.sh` fail in 3 s (AI, 2 Dec).
- **Feedback time:** 8–24 s; 26 runs on GitHub, all green
- **Release run:** [v1.4.0 CI](https://github.com/WafaaBajjouk/Nucleus/actions/runs/46863409081)
  was green at 11:39:50; the tag was made at 11:39:57

A pipeline file alone is not the process: CI runs the checks, the owner decides.

**Closing three limits (4 Dec):**

| Limit | Control | Status |
|---|---|---|
| A red check does not stop a push | **Local:** a [pre-push check](../../.githooks/pre-push) runs `check.sh` and stops the push | Done. A push with a failing test was blocked (AI, in a copy) |
| `main` is not protected | **GitHub:** every change needs a pull request with green CI | Owner to switch on |
| No red run on GitHub | One pull request that fails on purpose, then is closed | Owner to run |
| No review comment | Every pull request gets a written review note ([template](../../.github/pull_request_template.md)) | From the next pull request |

## Release and observability

*Slide 56: how a change reaches users, who decides, exposure, a user signal, recovery.*

- **Strategy:** a Git tag that users choose to pull. The owner decides.
- **Why this simple:** one user, one computer. A canary or feature flag would
  cost more than the risk. No public deployment is needed.
- **Process signal:** `/health`
- **User signal:** the page, its scripts, the projects and the app list work
  ([user-checks.mjs](../../scripts/user-checks.mjs))
- **Decision owner:** project owner. There is no automatic alert.
- **Exposure limit:** only people who pull, each on their own computer

## Recovery rehearsal

*Slide 56: the recovery approach, tried.*

Command: `node scripts/rehearse-recovery.mjs` (**owner**, on v1.4.0, 2 Dec)

| Step | Result |
|---|---|
| Failure injected | The page asks for a script that does not exist |
| Detected | `/health` said **ok**, but a user check **failed**, after 0.2 s |
| Decision | Roll back: stored data did not change format |
| Recovery | Stop, go back to the good version, start ([runbook](../runbook.md)) |
| Checked | Launched app still up; its saved data still there |
| Time and data loss | 0.3 s; no data lost |

![Owner's terminal on 2 Dec: v1.4.0 tagged, release file built, failure detected, recovered in 0.3 s](evidence/v1.4.0-release-and-recovery.png)

**What we learned:** the tests and the old release check **passed** this broken
version. We added the user check that now catches it.
**Limit:** a script ran the recovery, so a person's time to notice and decide is unknown.

## Readiness claim

- **Ready for:** one developer, on their own computer (macOS, Windows and others), with code they trust
- **Not ready for:** shared or public use, untrusted code
- **Main residual risk:** launched code runs in Docker and nobody inspects it
- **Changed after the rehearsal:** user checks are now part of the release check
- **Stop the next release if:** any check is red, or the rehearsal fails

## Shown and not shown (L20)

*Slide 57: keep demonstrated evidence apart from plans.*

| Shown | Not shown yet |
|---|---|
| v1.4.0 released after green CI | Owner trying SpendBook before release |
| Same file on Mac and Linux | Apps launched on Linux |
| A broken safety rule is stopped | A red run on GitHub |
| A red check stops a local push | `main` blocking a red change |
| Rollback without data loss | Rollback done by hand |
| Old version reads new data ([D](checkpoint-d.md)) | Use by another person |
| Runs on Windows and other computers (owner, 4 Dec) | Screenshots of those runs |
