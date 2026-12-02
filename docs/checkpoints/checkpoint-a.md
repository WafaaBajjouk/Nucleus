# Checkpoint A: Context

- Lesson: L04
- Date: 2026-12-02 (revises the [6 Nov version](archive/checkpoint-a.md))
- Owner: project owner (one person)
- Project version: `161d1fe`

**In three lines (L04):** Nucleus starts other people's web apps on your own
computer. Its user is a developer who must run a project they do not know.
Claim: a supported project can be started and is called ready only when it is
healthy.

## Problem frame

- Intended user: developer or student running an unfamiliar project
- Observed problem: setup needs ports, files and commands that are not obvious;
  a started app can still be broken. Seen by the owner only.
- Desired outcome: less time and fewer mistakes before the app is usable
- Current constraint: one person, one computer, Docker required

## Context and stakeholders

```mermaid
flowchart LR
    Dev["Developer"] -->|chooses, approves, launches| N["Nucleus"]
    N -->|starts and checks| D["Docker on this computer"]
    Author["Project author"] -->|public code| N
    D -->|health, logs| N
    N -->|ready or reason| Dev
```

| Stakeholder | Desired outcome | Incentive or constraint | Risk carried | Decision right |
|---|---|---|---|---|
| Developer | App works quickly | Little time to read setup guides | Runs unsafe code | Launch, approve, remove |
| Reviewer or teacher | Same result as the author | Cannot see the author's computer | Trusts a wrong "ready" | Accept or reject |
| Project author | Project is easy to run | May not use Docker | Project is refused | Change own files |
| Nucleus owner | Safe, explainable tool | Works alone, with AI | Maintains it alone | Scope and release |

**Excluded (L01):** teams, accounts, online hosting, apps with several services.

## Assumptions and first hypothesis

| Assumption | Why it matters | Evidence that could reject it | Status |
|---|---|---|---|
| Setup is a real cost for others too | Otherwise no need for Nucleus | Users set up as fast by hand | Open |
| Many projects have a Dockerfile | Otherwise most are refused | Count of real projects refused | Rejected for our sample: 1 of 3 imported had none |
| A health check means "usable" | Basis of "ready" | Healthy app that fails for a user | Rejected in part: see [E](checkpoint-e.md) |

Hypothesis: if Nucleus checks and starts a project in its own space, then setup
takes less time, because the steps are found and repeated by the tool.

## Thin increment

- Path: choose a project → launch → see it healthy → open it → remove it
- Run command: `cd project && npm install && npm start`
- Expected result: app is **Up, healthy**, and answers
- Actual result: observed 2 Dec (AI-run): SpendBook healthy, HTTP check passed
- Counterexample checked: an app that listens only to itself was marked Failed

| L04 claim type | Claim | Confidence |
|---|---|---|
| Problem | Setup costs time and causes mistakes | Low: owner only |
| Behaviour | Ready only after health passes | High: tests and live runs |
| Outcome | Setup becomes faster | None: not measured |

## Evidence boundary

- Claim supported: the behaviour claim, for supported projects, on one Mac
- Claim not supported: that anyone saves time
- Missing: an outside user; a timing comparison; Windows

## Feedback and decision

- Feedback received: the owner's use, 26 Nov to 2 Dec: the dashboard was slow;
  "local project" was confusing; "what happens without a Dockerfile?"
- Belief before: projects that matter have a Dockerfile
- Belief now: some do not, and refusing them hides the problem
- Changed: [ADR 0005](../adr/0005-suggest-a-dockerfile-only-with-approval.md)
  and SpendBook; names changed; list 2.0–2.4 s → 0.35–0.6 s
- Next hypothesis: someone new can launch SpendBook with the README alone
