# Nucleus

**Launch. Monitor. Verify.**

A dashboard to launch, monitor and verify Docker Compose projects. Each
launch runs in its own isolated Compose project; each instance can be
stopped, started, inspected (logs) and verified. Running apps are verified
automatically and charted by CPU and memory.

Nucleus runs on your computer for one user, with no accounts.

## Demo workspace

Nucleus ships with a demo workspace of five small projects built to show
it working. You can also import public GitHub repositories.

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

Requires Node.js 22.5+. Git is needed to import repositories. Docker Compose
and a running engine are needed to launch them. The application lives in
`project/`:

```sh
cd project
npm install
npm start
```

Open http://localhost:8000. Browsing works without Docker.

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

The server binds to loopback. Imported projects need a supported root Compose
file with one `app` service, one TCP port and a healthcheck. Without a Compose
file, a root Dockerfile with one `EXPOSE` port and a `HEALTHCHECK` is enough:
Nucleus generates the Compose file at launch. Review their code before launch. An instance is reported ready only after its health check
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
node scripts/smoke.mjs project/dist/nucleus-1.3.0.tar   # start it and check it
```

CI runs these on every pull request and push to `main`
([workflow](.github/workflows/ci.yml)), on Linux with the Node version in
`project/.nvmrc`.

## Project record

- [Checkpoint records A–E](docs/checkpoints/) (archived; to be revised)
- [Architecture decisions](docs/adr/)
- [Recovery runbook](docs/runbook.md) · [Changelog](CHANGELOG.md)

