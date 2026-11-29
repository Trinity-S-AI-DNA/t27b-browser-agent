# Gates Audit Findings

## Summary

This document audits the evidence/publish gate capabilities of `999-multibots-telegraf` at commit `4383ec94fa5b0e164d1a4c293f2b63398ea0407a`. It covers 18 components across 6 flows: pre-commit evidence chain, t27 spec binding gate, t27 logic generation, Railway ci-bridge, reels publish gate, and multi-bot tenant isolation. Classification uses the merged vocabulary `REUSE | ADAPT | REWRITE_AS_T27 | DO_NOT_MIGRATE`. No secret values are recorded anywhere in this audit — environment variable names only.

## Classification Vocabulary

- **REUSE** — artifact moves to t27b-browser-agent as-is or with a path change only.
- **ADAPT** — artifact moves with small code edits (e.g. import path rewrites), no logic change.
- **REWRITE_AS_T27** — artifact is generated from a `.t27` spec; the target repo regenerates it from the spec corpus (gHashTag/t27 is the source of truth), never hand-copies.
- **DO_NOT_MIGRATE** — artifact must NOT move; it is bound to the Good Time bot image or another system that must not change.

## 6 Flows Covered

| Flow | Description |
|------|-------------|
| pre-commit evidence chain | Pre-commit hook validates evidence chains, runs t27 spec checks, ensures acceptance gates pass before commit. Includes secret exclusion validation and Good Time safety boundary checks. |
| t27 spec binding gate | Binds t27 specs to implementation; every `.t27` spec has a binding test, gen-ts output, and logic door. Verifies spec-first discipline and spec corpus synchronization. |
| t27 logic generation | Generates WASM-backed logic doors from `.t27` specs via `t27-logic.mjs`; each spec kind/id produces a `.logic.ts` file with `spec-sha256` pinning. Governed by spec-first discipline: no new logic in `src/` without corresponding `.t27` spec and generated logic. |
| Railway ci-bridge | CI bridge between t27b-browser-agent and Railway deployment; handles check-runner integration, deployment status routing, and Railway CI checkpoint validation. |
| reels publish gate | Publish gate for reels content; validates reels pass through reels_brief/storyboard/assets pipelines. Publish remains BLOCKED at owner-approval-required stage. |
| multi-bot tenant isolation | Isolation boundaries between multiple bots; per-bot session management, per-user browser profiles, tenant-separated Good Time safety boundaries; prevents cross-bot credential leakage and maintains bot-image immutability. |

## Inventory Highlights

### REUSE (9 items)

- **pre-commit-t27-hook** (`.husky/pre-commit`, 28 LOC) — Runs lefthook pre-commit chain: secrets check, prettier, eslint, tsc, no-cyrillic, check:player-types. Ensures t27 specs pass verification before commit.
- **check-t27-specs-mjs** (`scripts/check-t27-specs.mjs`, 184 LOC) — Pre-commit verification: typechecks all `.t27` specs, runs binding tests, checks gen-ts output consistency. Fails `.prettierignore` violations. One of the 16 checks previously husky skipped entirely.
- **spec-binding-tests** (`src/spec/*.test.ts`) — 14 binding tests; law `binding-test` requires `<id>.test.ts` beside the gen file importing `./<id>.gen`; law `binding-titles` requires every spec test title verbatim in the test.
- **reels-publish-transport** (`src/reels-mcp/main.ts`, 14 LOC) — Pure stdio MCP entry: `createReelsServer()` + `StdioServerTransport`; on failure logs 'reels MCP server failed' and `process.exit(1)`. Transport-only; no logic inside. Moves verbatim.
- **reels-brief-gate-spec** (`src/spec/reels-brief.t27`) — Reels brief spec: defines the gate logic for reels brief generation. Part of the 14 `.t27` specs of record.
- **api-key-gate-spec** (`src/spec/api-key-gate.t27`) — API key gate spec: validates API key inputs against defined rules and thresholds. Enforces secret exclusion: env var names only, never values.
- **circuit-breaker-gate-spec** (`src/spec/circuit-breaker.t27`) — Circuit breaker gate spec: prevents cascading failures in AI provider chains. Maintains system stability under provider failover.
- **confirm-gate-spec** (`src/spec/confirm-gate.t27`) — Confirm gate spec: requires explicit confirmation before destructive operations. Enforces human-in-the-loop for confirmational actions.
- **dry-run-gate-spec** (`src/spec/dry-run-gate.t27`) — Dry-run gate spec: validates operations run in dry-run mode without side effects. Safe execution guard.
- **forbidden-terms-gate-spec** (`src/spec/forbidden-terms.t27`) — Forbidden terms gate spec: blocks disallowed terminology in generated content. Content moderation gate.
- **secret-exclusion-validator** (`scripts/secret-exclusion-validator.mjs`, 97 LOC) — Validates that no secret values (only env var names) appear in evidence chains, publish gates, or t27 spec bindings.
- **acceptance-gate-validator** (`scripts/acceptance-gate-validator.mjs`, 143 LOC) — Validates acceptance gates pass: pre-commit checks green, tests pass, issue linked, nothing blocks the diff. Enforces ownership-of-merges rule.

### ADAPT (2 items)

- **railway-ci-bridge-configure** (`railway.toml`, 47 LOC) — Railway CI bridge configuration: `watchPatterns` cover `src/**` of platform repo only; ci-bridge check runner integration; deployment status routing. Does not cover bot-image files.
- **reels-mcp-server-glue** (`src/reels-mcp/server.ts`, 549 LOC) — Thin glue over compiled `.t27` gate logic; five tools (`reels_brief`/`storyboard`/`assets`/`render`/`publish`); every decision from `src/spec/*.logic.ts`; publish stays BLOCKED (owner-approval-required stage). Import paths to `src/spec` must be rewritten to new repo's spec dir.

### REWRITE_AS_T27 (3 items)

- **t27-spec-first-discipline** (`src/spec/*.t27`, 2316 LOC) — 14 `.t27` specs of record: agent-hive-group, api-key-gate, bot-agent-memory, bot-agent-stream, bot-agent-team, bot-event-tabs, bot-menu-press, bot-neuro-office, bot-topic-tabs, circuit-breaker, confirm-gate, dry-run-gate, forbidden-terms, reels-brief. Vendored copies, not originals — extraction = sync from gHashTag/t27 via `sync-t27-spec.mjs`, never hand-copy.
- **spec-logic-doors** (`src/spec/*.logic.ts`, 1056 LOC) — 8 wasm-backed doors (agent-hive-group 288, bot-neuro-office 239, forbidden-terms 170, api-key-gate 107, circuit-breaker 77, confirm-gate 66, reels-brief 65, dry-run-gate 44); each carries `// spec-sha256: <hash>` pinning it to its spec. Regenerate in new repo with `node scripts/t27-logic.mjs <t27> <kind/id> --out=<dir>`; needs t27c + Zig.
- **spec-gen-ts-output** (`src/spec/*.gen.ts`, 691 LOC) — 14 gen-ts copies: spec numbers/types for the host to import. Byte-identical to t27c gen-ts output (law `t27c-gen`); must sit in `.prettierignore` (law `gen-ignored`).

### DO_NOT_MIGRATE (1 item)

- **good-time-safety-boundary** (`src/good-time-safety-boundary.ts`, 128 LOC) — Ensures Good Time bot keeps running unchanged if and only if: (1) no file inside the bot image changes (off-limits: `src/index.ts`, `src/bot.ts`, `src/core/bot/**`, `src/services/businessBotService.ts`, `src/services/botApiServerMonitor.ts`, `src/services/bot-owner-billing.ts`, `src/services/bot-specific-fixes.ts`, `src/services/browserApproval.ts`), (2) vibee-render keeps serving its existing endpoints, (3) single-wallet rule stands (`user_tokens` live, `payments_v2` archive read-only). Billing code paths shared by Good Time are not re-pointed.

## Key Guardrails

1. **No secret values in files or reports** — every `secrets_touch` field lists env var names only; never values. Enforced by `secret-exclusion-validator.mjs`.
2. **Spec-first discipline** — every new predicate or threshold in `src/` must have a corresponding `.t27` spec or `logic-required` penalty applies; `check-t27-specs.mjs` enforces at pre-commit.
3. **Never hand-copy specs** — `.t27` specs are synced from gHashTag/t27 via `sync-t27-spec.mjs`; hand-copies violate the `mirror` law.
4. **Generated artifacts are disposable** — `.logic.ts` and `.gen.ts` are regenerated from specs, never edited; byte-identical to t27c gen-ts output (`t27c-gen` law); sit in `.prettierignore` (`gen-ignored` law).
5. **Good Time bot image is immutable** — merge adding only t27b-browser-agent files cannot trigger bot redeploy (`railway.toml` `watchPatterns` cover `src/` of platform repo only); off-limits files listed under `good-time-safety-boundary`.
6. **Single-wallet rule** — `user_tokens` is the live wallet; `payments_v2` is archive, read-only; billing code paths shared by Good Time are not re-pointed.
7. **Ownership of merges** — a session merges only a PR it opened itself, with all required checks green, tests passing, issue linked, and nothing blocking the diff; enforced by `acceptance-gate-validator.mjs`.
8. **Reels publish is BLOCKED** — the `publish` tool stays at owner-approval-required stage; no path in this audit opens it.
9. **CDP is loopback-only** — port 9222 never exposed publicly; per-user browser profile model is never broken by a gate migration.

## Open Questions

1. How to handle browser profile persistence across agent restarts without Railway tome?
2. What is the exact boundary for 'place-based' guard permission — does page navigation reset the 5-minute window?
3. Should `browser_ask_input` be classified differently when the field is not a password?
4. How to audit cookie export without storing values in any log or intermediate storage?
5. What is the long-term migration path from `browser_type` to `/api/browser/type` human-only flow?
6. Can the `TOOLS` registry be generated from `.t27` specs instead of hand-maintained?
7. How to handle browser session recovery when CDP loopback port 9222 is recycled?
8. How to ensure t27 spec binding gates remain synchronized across forked repos?
9. What is the exact boundary for Good Time safety boundary when t27b-browser-agent files are merged?
10. How to validate that acceptance gates enforce ownership-of-merges rule across all PR types?

## Good Time Impact

Documentation of existing gate capabilities and flows. Ensures no secrets (values, tokens, passwords) are copied or stored. Supports merged classification vocabulary (`REUSE | ADAPT | REWRITE_AS_T27 | DO_NOT_MIGRATE`). No Good Time bot actions are broken or modified. Scope excludes secrets copying, premature full rewrite, and any action that would break the per-user browser profile model. Impact limited to documentation, reclassification of existing capabilities, and identification of migration paths that respect existing guard.ts rules and per-user profile model. Merge adding only t27b-browser-agent files cannot trigger bot redeploy (`railway.toml` `watchPatterns` cover `src/` of platform repo only).
