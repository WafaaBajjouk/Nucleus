# Nucleus

**Launch. Monitor. Verify.**

A dashboard to launch, monitor and verify Docker Compose projects. Each
launch runs in its own isolated Compose project; each instance can be
stopped, started, inspected (logs) and verified. Running apps are verified
automatically and charted by CPU and memory.

Nucleus runs on your computer for one user, with no accounts.

## Demo workspace

The five demo projects below are there the first time you start Nucleus.
They do not run until you launch them.

| Demo project | What it does |
|---|---|
| TaskNest | Task tracker; data kept across restarts (a Docker volume) |
| UnitLab | Converts distances (meters, kilometers, feet, miles) |
| JsonDesk | Validates and formats JSON |
| SpendBook | Expense tracker, **without Docker files on purpose**, to test the feature below |
| TextScope | Counts words, characters, lines and paragraphs |

**Test the Dockerfile suggestion.** SpendBook has no Dockerfile and no Compose
file. Open the graph, point at SpendBook, choose **Suggest a Dockerfile**, read
and approve the suggestion, then launch it.

**The data is real.** Status, health, CPU, memory, logs and checks are read
live from Docker for the apps actually running. Nothing is mocked.

## Run

You need Node.js 22.5+, Docker with Compose (to launch apps) and Git (to add
projects).

```sh
git clone https://github.com/WafaaBajjouk/Nucleus.git
cd Nucleus/project
npm install
npm start
```

Before your first push, turn on the check that stops a push when a test fails:
`git config core.hooksPath .githooks`

Open http://localhost:8000. Browsing works without Docker. Dark mode is the
default.

## Add a project

Choose **Add project** and paste a GitHub link. The repository must be
**public** and have one of these in its main folder:

| It has | What it needs |
|---|---|
| A Compose file | One service called `app`, one port, a health check |
| A Dockerfile | One `EXPOSE` port and a `HEALTHCHECK` |
| No Docker files | Nucleus can suggest a Dockerfile for Node.js (npm), Flask, FastAPI and HTML projects |

Read the code first: launching runs it in Docker. Nothing starts until you
launch it.

Node is pinned in `project/.nvmrc`. The example images name their base image
by digest (`node:22-alpine@sha256:…`), so a rebuild uses the same base.

## Architecture

```mermaid
flowchart LR
    User["User"] <--> UI["Dashboard · graph · import form"]
    UI <--> HTTP["HTTP controllers"]
    HTTP <--> Core["Catalogues and services"]
    Core <--> Examples["Bundled examples"]
    Core <--> Imported["Local imported repositories"]
    Core <-->|"Clone public repository"| GitHub["GitHub"]
    Core <-->|"Compose · status · usage"| Docker["Docker Engine"]
    Docker --> App["Launched project"]
    Core <--> Records["Local instance records"]
```

The server can be reached only from this computer. An instance is reported ready only after its health check
passes, also after a stop and start. Docker status and resource figures are refreshed periodically; they
are not continuous monitoring.

## Checks

```sh
cd project
npm test
npm run test:examples
```

From the repository root:

```sh
./scripts/check.sh                                      # every check
./scripts/package.sh                                    # release file + SHA-256
node scripts/smoke.mjs project/dist/nucleus-1.4.0.tar   # start it and check it
node scripts/rehearse-recovery.mjs                      # practise a recovery (Docker)
```

CI runs these on every pull request and push to `main`
([workflow](.github/workflows/ci.yml)), on Linux with the Node version in
`project/.nvmrc`.

## Quality gates

A change reaches `main` only through a pull request with green CI.

| Gate | Where | Stops |
|---|---|---|
| `pre-push` check | Your computer | A push with a failing test |
| CI (`test`, required) | GitHub | A merge with a failing test |
| Protected `main` | GitHub | Direct pushes and force pushes |

**Evidence (4 Dec 2026).** `test` is required on `main`:

![Ruleset: test is a required status check](docs/checkpoints/evidence/ruleset-test-required.png)

A pull request that fails on purpose cannot be merged
([PR #15](https://github.com/WafaaBajjouk/Nucleus/pull/15)):

![Failing check marked Required; Merge pull request is disabled](docs/checkpoints/evidence/red-pr-merge-blocked.png)

Recovery practice on v1.4.0: a broken version is found and undone in under a
second, with no data lost ([details](docs/checkpoints/checkpoint-e.md#recovery-rehearsal)).

## Project record

- [Checkpoints A–E](docs/checkpoints/)
- [Known limitations](docs/known-limitations.md) · [Working agreement](docs/working-agreement.md)
- [Architecture decisions](docs/adr/)
- [Recovery runbook](docs/runbook.md) · [Changelog](CHANGELOG.md)

