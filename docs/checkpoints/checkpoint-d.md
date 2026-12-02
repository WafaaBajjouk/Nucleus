# Checkpoint D: Architecture in context

- Lesson: L16
- Date: 2026-12-02 (revises the [earlier version](archive/checkpoint-d.md))
- Owner: project owner
- Project version: `161d1fe`

## The view

```mermaid
flowchart LR
    Dev(("Developer"))
    subgraph PC["This computer"]
      subgraph NU["Nucleus: one Node process"]
        UI["Pages"] --> API["Controllers: local requests only"]
        API --> INS["Instance service"]
        API --> PRO["Project service"]
        INS --> SUG["Dockerfile suggester"]
        PRO --> SUG
        INS --> ACT["Activity"]
      end
      INS --> REC[("Instance records")]
      PRO --> SRC[("Project copies")]
      INS -->|Compose commands| DK["Docker"]
      DK --> APP["Launched app"]
    end
    Dev --> UI
    Dev -->|opens| APP
    PRO -->|clone| GH["GitHub"]
```

**Who holds the truth:** Docker for running state; GitHub for project code;
records for intent and history. **Key contract:** one service `app`, one port,
one health check. **Flow:** page → controller → validate → `compose up --wait`
→ read port → ready.

## Change scenario

- Likely change: launch projects that have no Dockerfile (done)
- Driver: user need; one of three imported projects could not launch
- Affected boundary: launch request and instance record
- Cost if delayed: those projects stay unusable

## Decision record

- ADR: [0005](../adr/0005-suggest-a-dockerfile-only-with-approval.md)
- Decision: suggest a Dockerfile; run only the exact text a person approved
- Rejected simpler option: run the guess at once; nobody would have checked it
- Trade-off accepted: one more step; three kinds of app only
- Revisit trigger: several real projects of one unsupported kind are refused

## Ownership and communication

| Area | Owner | Required collaborators | Wait or load risk |
|---|---|---|---|
| Safety rules, launch | Owner | Docker | One 1,200-line file is hard to review |
| Pages | Owner | none | Low |
| Suggested Dockerfiles | Owner | Project author | Wrong guess of the port |
| Releases | Owner | GitHub | One person: nobody can step in |

- Ownership map: this table
- Change made: ADRs, runbook and one check command, so another person can start

## Compatible evolutionary change

- Old contract: launch sends `projectId` and optional `requestId`
- New contract: may also send `approval`; a record may also hold `approved`
- Compatibility strategy: add only; never rename; unknown fields are kept
- Executed test: the newest version launched two apps; then **v1.1.1 started on
  the same data** (AI-run, 2 Dec)
- Result: v1.1.1 listed, stopped, started, verified and removed both
- Limit: v1.1.1 cannot start a suggested launch itself, or read the activity list

## Fitness decision

- Fits because: one person, one computer, one release; no network between parts
- Made harder by: the large instance service; tests use a fake Docker
- Pattern not copied: microservices. No evidence of separate teams or scaling.
- Next review: before any feature that needs more than one service (owner)

## L16 questions

1. **Remove a component?** Without validation, a project could open folders on
   the computer. [C](checkpoint-c.md) shows the cost: one missing test hid this.
2. **Copies disagree?** Docker wins. If it does not answer, the page says
   Unknown. One damaged record no longer hides the rest (fixed 2 Dec).
3. **Retry after a timeout?** Launch carries a request id, so a retry returns
   the first app. Checked live on 26 Nov (AI-run).
4. **Change without changing everyone?** Yes for added fields; shown above.
5. **How would we notice it no longer fits?** Promise: "ready" means healthy.
   Tests can disprove it before release; Verify at run time. Missing: Nucleus
   does not recheck running apps on its own. The owner investigates.
