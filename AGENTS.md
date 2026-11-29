# AGENTS.md

## Purpose

`t27b-browser-agent` is a `.t27`-first workspace for extracting, redesigning,
and operating browser automation as explicit, verifiable orchestration.

The repository does not fork the source product. It extracts reusable concepts,
maps them to `.t27` specs, and builds a new browser-agent stack with explicit
evidence boundaries.

## Current state

STATUS: M2_COMPLETE
HEAD: see `git log -1`
NEXT_GATE: owner picks the next M3 spec

M0 is complete:

- Four audit zones completed
- 137 deduplicated components inventoried
- 22 flows mapped
- 38 reusable assets identified
- 24 open questions recorded
- 124,471 source lines measured
- `EXTRACTION_AUDIT.md` complete
- CI prepared
- M2 plan prepared

## Non-negotiable rules

1. Never claim `COMPLETE`, `PASSED`, `PROVEN`, or `ACHIEVED` without reproducible evidence.
2. Never modify the source repository during extraction.
3. Never store secret values; record only environment-variable names.
4. Never touch Good Time production tenant, Railway deployment, or immutable image.
5. Never publish reels or perform external browser actions without owner approval.
6. Never deploy without explicit owner approval.
7. Never create or push a remote repository without explicit owner approval.
8. Keep browser actions loopback-only until M2 acceptance is explicitly expanded.
9. Keep `.t27` as the source of truth for orchestration behavior.
10. Keep evidence separate from implementation claims.

## Evidence vocabulary

| Status | Meaning |
|---|---|
| PREPARED | Artifact exists, but is not independently verified |
| READY | Local checks pass; external validation remains |
| PASSED | A defined test or check passed |
| PROVEN | Reproducible evidence exists for the exact claimed boundary |
| ACHIEVED | End-to-end objective completed with durable evidence |
| BLOCKED | Work cannot continue without an external dependency |
| OWNER_GATE | Action requires explicit owner approval |

## M0 evidence

| Artifact | Status | Proof |
|---|---|---|
| `audit/inventory.json` | PASSED | Valid merged JSON |
| `docs/EXTRACTION_AUDIT.md` | PASSED | Complete audit document |
| `make audit` | PASSED | `audit json ok` |
| `make check-specs` | PASSED | `specs ok` |
| Secret scan | PASSED | 0 findings |
| Source worktree | CLEAN | `git status --porcelain` returned 0 lines |
| CI workflow | PREPARED | `.github/workflows/ci.yml` |
| M2 plan | PREPARED | `docs/M2_PLAN.md` |

## M1 owner gate

Do not create or push the remote repository automatically.

Required owner approval:

```text
CREATE Trinity-S-AI-DNA/t27b-browser-agent
PUSH main HEAD c93c7b6
VERIFY CI
VERIFY remote HEAD == local HEAD
```

After approval:

```bash
gh repo create Trinity-S-AI-DNA/t27b-browser-agent --private
git remote add origin git@github.com:Trinity-S-AI-DNA/t27b-browser-agent.git
git push -u origin main
```

Then verify:

```bash
gh repo view Trinity-S-AI-DNA/t27b-browser-agent
git ls-remote origin main
gh run list --limit 1
```

## M2 rules

M2 must remain minimal:

- one browser task
- loopback-only
- `.t27`-driven
- adapter-generated
- evidence-producing
- no external network
- no Good Time interaction
- no production deployment

## Commit discipline

Use small, topic-scoped commits:

- `audit: merge four-zone extraction inventory`
- `docs: add extraction audit and acceptance evidence`
- `ci: add t27c build and repository checks`
- `docs: add M2 first orchestration plan`
- `chore: close M0 and prepare M1 owner gate`

Do not mix audit, CI, documentation, and infrastructure changes in one commit.

## Failure protocol

When a check fails:

1. Stop before making speculative changes.
2. Capture the exact command.
3. Capture the full error.
4. Identify the smallest reproduction.
5. Record the blocker in evidence.
6. Do not mark the task complete.
7. Ask for owner input only when a real external decision is required.
