# AGENTS.md

## Purpose

`t27b-browser-agent` is a `.t27`-first workspace for extracting, redesigning,
and operating browser automation as explicit, verifiable orchestration.

The repository does not fork the source product. It extracts reusable concepts,
maps them to `.t27` specs, and builds a new browser-agent stack with explicit
evidence boundaries.

## Current state

STATUS: M3_CLICK_PASS (WASM subtask BLOCKED — see `REPORT_M3_WASM.md`)
HEAD: see `git log -1`
NEXT_GATE: owner picks the next M4 spec

Verified live on 2026-12-02: `make audit` ok, `make check-specs` ok,
`make m2-e2e` EXIT=0 (evidence `2026-12-02T02-39-58-756Z`),
`make m3-click-e2e` EXIT=0 (positive + guard-negative verdict PASS,
evidence `evidence/m3-click-guard/2026-12-02T02-36-55-757Z/`).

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

## M2/M3 evidence

| Milestone | Artifact | Status | Proof |
|---|---|---|---|
| M2 open-read | `evidence/m2-first-orchestration/2026-11-29T21-13-47-438Z/RESULT.json` | PASSED | `verdict: PASS`, loopback-only |
| M3 guard-by-place click | `evidence/m3-click-guard/2026-11-30T08-53-05-277Z/RESULT.json` | PASSED | positive click confirmed by marker; guard-negative fails closed; loopback-only |
| M3 WASM deep-dive | `REPORT_M3_WASM.md` | BLOCKED_T27C_WASM | t27c v0.5.2 has no `gen-wasm` subcommand |

## M3 open blocker: t27c gen-wasm

The M3 guard/decision logic currently lives in the generated TS door
(`click.gen.ts` emits constants only — no fn bodies) plus mechanical
predicate application in the runner. Per owner order: "если текущий t27c
gen-wasm отсутствует или не поддерживает нужную конструкцию — сначала
почини/расширь компилятор, а не пиши guard на JS". The compiler extension
target is `https://github.com/gHashTag/t27`: add `gen-wasm` emitting
`decide(place, observation) -> { action: "click" | "deny", reason, timeoutMs }`.
Until then the click guard is fail-closed plumbing, not a compiled module.

## Vertical slice (the one proven path)

```text
specs/browser/*.t27            (decides: thresholds, allowlists, predicates, tests)
  -> t27c check / test-report  (compiler proves the logic in-process)
  -> t27c gen-ts               (emits the door: constants only, no fn bodies)
  -> services/browser-controller/  (t27-plumbing: CDP over loopback, decides nothing)
  -> evidence/<task>/<ts>/     (RESULT.json + RUN.log + screenshot + SHAs + verdict)
```

Layer law: a number that a spec owns may never appear in the adapter;
a claim that evidence does not prove may never be reported as done.

## M4 gate (candidates, owner picks one)

1. `t27c gen-wasm` — compiler extension first (unblocks the BLOCKED item);
2. `browser-type.t27` — guarded typing (never carries passwords);
3. `ask-permission.t27` — the 5-minute permission window as spec arithmetic;
4. `dev-loop.t27` — watch → reload → probe → screenshot → verdict loop for
   developing sites/apps from `.t27` event specs.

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
