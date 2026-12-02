# Checkpoint B: Operating model

- Lesson: L08
- Date: 2026-12-02 (revises the [earlier version](archive/checkpoint-b.md))
- Owner: project owner
- Project version: `161d1fe`

**Lifecycle (L05):** iterative and incremental. It fits because the main
uncertainty is how different real projects are, and only trying them shows it.
A fixed plan would commit too early.

## Uncertainty profile

| Area | What is known | Main uncertainty | Cost of late learning |
|---|---|---|---|
| Problem | The owner has it | Do others? | A tool nobody needs |
| Solution | Docker gives isolation and health | Which projects fit | Rules rewritten late |
| Delivery | CI takes 8–24 s | Does review find mistakes? | Faults reach `main` |

## Visible flow

- Work item traced: launch projects without a Dockerfile, [PR #13](https://github.com/WafaaBajjouk/Nucleus/pull/13)
- Stages: owner's question → options → owner chooses → AI builds and tests →
  owner tries it → PR → CI → merge

| Step (2 Dec) | Time | Moves on when | Decided by |
|---|---|---|---|
| Question asked and bug confirmed | ~10:56 | Cause is understood | Owner |
| Feature chosen | ~11:00 | Owner says "build it" | Owner |
| Commit | 11:11 | Local checks pass | Owner |
| PR opened | 11:14 | CI passes (19 s) | CI, then owner |
| Merged | 11:20 | Owner accepts | Owner |

- Main wait (observed): the Dockerfile-to-Compose change was committed on
  6 Nov and merged on 26 Nov. **It waited 20 days for integration.**
- Batch (observed): PRs #4–#12 were merged in 12 minutes on 26 Nov. Eight of
  the nine were merged within 25 s of opening.
- Current cadence: bursts of work (2, 6, 26 Nov, 2 Dec), not a fixed rhythm
- Work-in-progress policy: one feature at a time since 2 Dec

## Feedback mechanism

| Signal | Who can act | Decision deadline | Artifact that changes |
|---|---|---|---|
| CI result | Owner | Before the next change | Code |
| Owner tries a feature | Owner | Before the next feature | Feature list |
| Broken-on-purpose check | Owner | Before release | Tests |
| Outside user | Owner | Proposed: before the exam | README, scope |

## Evidence

- Flow history: `git log --date=iso` and the
  [pull requests](https://github.com/WafaaBajjouk/Nucleus/pulls?q=is%3Apr)
- Observation: after 26 Nov, changes became smaller and reached `main` in minutes
- Alternative explanation: these changes were simply easier
- Evidence limit: 13 PRs, one person. **No PR has a review comment on GitHub**,
  so this trace cannot show that review found anything. There is no board.

## Policy decision

| Policy | Decision | Reason |
|---|---|---|
| Iterative lifecycle, one feature at a time | Keep | Each trial changed the next choice |
| One PR for every small change | Stop | 10-second PRs were ceremony (L07), not feedback |
| PR for big changes; `main` for small ones | Change | Owner's decision, 2 Dec |
| Run `check.sh` before every push | Change (proposed) | On `main`, CI reports only after the push |

- Revised backlog since A: cleanup, history, project update and cancel came
  first; launching without a Dockerfile was added after the owner's question;
  several-service apps and hosting were left out
- Next review trigger: CI fails on `main`, or a fault is found after merge (owner)

**Specification (L08):** spec-anchored. The owner keeps the
[specs](../spec-stop-start.md) true when behaviour changes. Newer features have
tests and an ADR but no spec yet.
