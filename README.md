# t27b-browser-agent

`.t27`-first browser agent workspace.

AI-browser capabilities extracted from `999-multibots-telegraf` into a
standalone `.t27`-native repository. One browser, two pilots: the agent drives
the person's real browser, every action is visible, the person can take the
wheel at any moment.

- Owner decision 2026-09-21: every client gets their own real browser on the
  server — their profile, their logins, their cookies. No invisible mode, ever.
- Logic is written in t27b (`.t27` specs) first; TypeScript under `services/`
  is extracted, adapted code plus generated artifacts, not hand-written logic.
- Passwords are typed by the person only. The guard is by place, not by action.
- CDP never leaves the pod. Closing a session keeps logins; deleting a profile
  erases them.

## Status

STATUS: M3_CLICK_PASS
HEAD: see `git log -1`
NEXT_GATE: owner picks the next M4 spec

| Milestone | Status | Evidence |
|---|---|---|
| M0 extraction audit | COMPLETE | `audit/inventory.json`, `docs/EXTRACTION_AUDIT.md` |
| M1 remote push | COMPLETE | `Trinity-S-AI-DNA/t27b-browser-agent`, private; CI blocked only by GitHub Actions billing (owner side) |
| M2 first E2E browser task | COMPLETE | `evidence/m2-first-orchestration/2026-11-29T21-13-47-438Z/RESULT.json` (`verdict: PASS`, loopback-only) |
| M3 guard-by-place click | COMPLETE | `evidence/m3-click-guard/2026-11-30T08-53-05-277Z/RESULT.json` (`verdict: PASS`; positive click confirmed by marker, guard-negative fails closed; loopback-only) |

## M0 audit snapshot

The source repository was audited read-only. No source code was modified.

| Metric | Value |
|---|---:|
| Raw findings | 148 |
| Deduplicated components | 137 |
| Browser flows | 7 |
| Gate flows | 6 |
| Orchestration flows | 9 |
| Total mapped flows | 22 |
| Reusable assets | 38 |
| Open questions | 24 |
| Measured source lines | 124,471 |

Classification:

| Decision | Count |
|---|---:|
| REUSE | 80 |
| ADAPT | 4 |
| REWRITE_AS_T27 | 10 |
| DO_NOT_MIGRATE | 43 |

## M0 acceptance

| Check | Result |
|---|---|
| Four audit zones completed | PASS |
| Merged inventory JSON valid | PASS |
| Extraction audit complete | PASS |
| Browser flows guarded | PASS |
| Orchestration flows mapped to `.t27` | PASS |
| Reels publish boundary explicit | PASS |
| Good Time blast radius documented | PASS |
| Secret policy documented | PASS |
| `make audit` | PASS |
| `make check-specs` | PASS |
| Secret scan | PASS, 0 findings |
| Source worktree clean | PASS |

## Safety boundaries

- Good Time is a production Railway tenant bot, not a local code path.
- The Good Time tenant, its Railway deployment, and its immutable image are out of scope.
- Reels publishing remains owner-gated.
- Only environment-variable names may be recorded; secret values are forbidden.
- The source repository remains read-only during extraction.
- Browser actions must remain loopback-only until M2 acceptance is explicitly expanded.

## M2: first end-to-end task

The first M2 target is a minimal, loopback-only browser task:

```text
specs/browser/open-read.t27
  -> t27c gen-ts
  -> services/browser-controller adapter
  -> evidence/m2-first-orchestration/<timestamp>/
```

Acceptance:

- `.t27` spec drives one real browser action
- adapter is intentionally minimal
- evidence is generated
- no external network access
- no Good Time interaction
- no production deployment

## Layout

```
specs/            .t27 specs: browser, agent, orchestration, integrations
t27/              compiler, runtime, evidence tooling
services/         browser-agent, browser-controller, mcp-gateway
ui/miniapp        mini app UI (Browser tab and friends)
evidence/         run evidence and publish gates
audit/            extraction audit (M0)
docs/             documentation
```

## Working contract

Agent operating rules, evidence vocabulary, and the M1 owner gate live in
[AGENTS.md](AGENTS.md). One task per issue; done means artifact plus tests plus
evidence, or it is not done.
