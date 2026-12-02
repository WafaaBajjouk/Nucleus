# ADR 0005: Suggest a Dockerfile, run it only after approval

**Status:** accepted (2 Dec 2026, PR #13) · **Decider:** project owner

## Context
Projects without a Dockerfile could be imported but never launched. ADR 0004
says Nucleus guesses nothing, which still holds for projects with a Dockerfile.

## Decision
Nucleus reads the files as text and suggests a Dockerfile for Node.js, Flask,
FastAPI and plain HTML projects. A person can change the port and the start
command, and must approve the exact text. The server builds the text again
and refuses the launch if its SHA-256 differs from the approved one.

## Rejected
- **Launch the guess directly:** nobody would have checked it.
- **Free editing of the Dockerfile:** harder to keep safe, and a person who
  can write one can add it to the project.
- **An outside tool (Buildpacks):** one more tool to install and keep updated.

## Consequences
- More projects can launch, under the same Compose and health rules.
- Approval covers the Dockerfile, not the project's own code.
- The port may be a wrong guess; the health check then fails visibly.
- Package versions can change if the project does not fix them.

## Revisit when
Several real projects of one unsupported type are refused.
