# Changelog

## Unreleased

- SpendBook, a fifth demo project, has no Dockerfile on purpose.
- Suggest a Dockerfile for Node.js, Flask, FastAPI and HTML projects that
  have none; it runs only after you approve the exact text.
- A missing Dockerfile is named, not reported as missing Docker.
- Launch progress by step, and Cancel with cleanup.
- Update or remove an imported project; a damaged one no longer hides the rest.
- Activity history: launches, stops, starts, checks, problems, removals.
- Filter instances, and remove all stopped ones at once after confirming.

## 1.3.0

- `/health` and `/version`; the page footer shows the running version.
- One check command, a release file with a SHA-256, and a smoke check.
- A damaged record no longer breaks the dashboard; interrupted launches
  are reported.

## 1.2.0

- Dashboard charts: CPU and memory by running app, with hover tooltips.
- Every running app is verified when Nucleus starts, and each launch or
  start is verified when it becomes ready.
- Each running app shows its latest log line.
- Labels say demo projects and demo workspace; the app and README explain
  that the four demo projects were built for it and all data is real.

## 1.1.1

- Faster dashboard: the instance list no longer waits for `docker stats`
  (2.0–2.4 s → 0.35–0.6 s with 22 instances); one background call
  measures all running apps.

## 1.1.0

- Logs for a selected instance, or the output saved at a failed launch.
- Verify: Docker health plus an HTTP answer; result shown on the row.

## 1.0.0

- Stop and start a selected instance; start passes the health check again.
- Launch is safe to retry: a repeated `requestId` returns the first instance.
- CI on every pull request and push to `main` (Linux, Node from `.nvmrc`).
- Example base images pinned by digest.
- Architecture record (Checkpoint D), ADRs and a recovery runbook.

## 0.1.0 (6 Nov 2026)

- Browse bundled examples; import public GitHub repositories.
- Launch in an isolated Compose project on a random loopback port.
- Live state, health, CPU and memory read from Docker.
- "Ready" only after the health check passes (PR #1).
- Compose generated from a Dockerfile with one `EXPOSE` and a `HEALTHCHECK`.
