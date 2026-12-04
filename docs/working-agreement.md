# Working agreement (one person, with AI)

**Roles:** AI (Claude Code) writes the code. The owner decides what to build,
reviews the code, makes the pull requests and publishes.

**Flow:** one feature at a time. Every change goes through a pull request;
`main` is protected and needs green CI.

## Definition of Done

- `./scripts/check.sh` passes (the pre-push check runs it).
- The pull request has a written review note.
- The main risk has a test, and the test fails when the rule is broken.
- The feature was tried in the real app.
- What people see and the docs say the same thing.
- AI's part and what is still unknown are recorded.

**Stop work when:** data could be lost, a safety rule fails, or CI is red.

**AI may never:** push, publish, or delete the owner's data on its own.
