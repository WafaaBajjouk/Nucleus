# Checkpoint C: Quality evidence

- Lesson: L12
- Date: 2026-12-02 (revises the [6 Nov version](archive/checkpoint-c.md))
- Owner: project owner
- Project version: `161d1fe` plus the change that adds this file

## Quality claim

A project added from outside cannot open folders on the computer, gain extra
rights or be reached from the network **through its Compose file**.

## Risk-control map

| Failure | Probability basis | Impact | Detectability | Recovery cost | Control | Residual risk |
|---|---|---|---|---|---|---|
| 1. Project reaches the computer (**top risk**) | Unknown; code is not ours | Very high | Low after launch | Very high | Prevent: refuse unsafe settings. **Non-test:** person reads the code first | The code still runs in Docker |
| 2. False "ready" | Happened: PR #1 | High | Verify, health | Low | Detect: health required, HTTP check | Weak checks can pass |
| 3. Wrong data deleted | Unknown | High | Too late | Impossible | Prevent: ask, then recheck each app | A person confirms by mistake |
| 4. Unapproved Dockerfile runs | Unknown | High | Fingerprint | Low | Prevent: **human approval** of the exact text | Approval without reading |
| 5. Broken page is released | Happened in practice | Medium | User checks | Seconds | Detect and recover: smoke check, go back | Only checked paths are covered |

**Why risk 1 matters most:** it harms things outside Nucleus and cannot be undone.

## Executed evidence

Expected: breaking a safety rule makes at least one test fail.

- Relevant check: nine rules broken one at a time, in a copy (AI-run, 2 Dec)
- Command: `cd project && npm test`
- Result: **8 of 9 caught.** The missed one let a project open folders on the
  computer. A test was added; then **9 of 9**. 109 tests pass.
- Defect it can detect: removing the folder rule fails
  "imported Compose projects cannot open folders on the computer"
- Blind spot: 108 green tests did not show this hole. A test count is not proof.
- Evidence boundary: nine chosen mutations; a fake Docker in unit tests; no
  security review; no attack on the running app

| Rule broken | Caught |
|---|---|
| Health check, network address, random port | Yes |
| Approval match, cleanup recheck, safe retry | Yes |
| Extra rights, requests from other sites | Yes |
| **Folders on the computer** | **No, then yes** |

## Review record

- Change reviewed: [PR #1](https://github.com/WafaaBajjouk/Nucleus/pull/1), health check required
- Independence: **weak.** The same AI found the fault and wrote the fix; the
  owner accepted it. The failing test is the independent check.
- Main question: can a project without a health check be called ready? It could.
- Decision: accept the fix; keep refusing such projects
- Resulting change: `ba8bce8`. Deliberately kept: some real projects stay refused.
- Missing: no GitHub review comments. The exam-sprint example used on 6 Nov
  could not be reached publicly on 2 Dec, so others cannot repeat it.

## AI provenance

- AI used: yes, Claude Code wrote the code, tests and drafts
- Log entry: kept privately by the owner; the material facts are here
- Human-owned decision: what to build, code review, pull requests, publishing
- Independent verification: broken-on-purpose checks, real Docker runs, CI on Linux
- Corrected AI output:
  - a chart drew idle apps as full bars; fixed after looking at it
  - the release file lacked its identity; the smoke check caught it
  - an AI command stopped the owner's running Nucleus and another deleted the
    private AI log (restored). Rule since: stop by port, test in a copy.

## Confidence decision

- Confidence justified: the nine rules are enforced and tested
- Important unknown: whether other unsafe settings get through
- Control to change: break a rule on purpose before trusting its test (minutes)
- Definition of Done change: added to the [working agreement](../working-agreement.md)
