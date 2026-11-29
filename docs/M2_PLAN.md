# M2 Plan — First end-to-end browser task on .t27

Issue: `T27B_BROWSER_AGENT_M2_FIRST_ORCHESTRATION`
Predecessor: M1 (remote created, pushed, CI green).

## Goal

One `.t27` spec drives **one real browser action**, end-to-end, with evidence on disk — the smallest vertical slice that proves the repo's architecture: spec decides, adapter transports, evidence proves.

## The task

`browser-open-read`: open a public loopback-served page and read it back.

1. Spec `specs/browser/open-read.t27` — owner of every number: URL allowlist rule (loopback only for M2), read-timeout, max content length, success predicate.
2. `t27c` compiles it; `t27c gen-ts` emits the typed door the adapter imports; spec tests run in-process.
3. Adapter `services/browser-controller/` — transport only ("t27-plumbing"): CDP over loopback to the controller browser, one `navigate` + one `read`. It decides nothing; every threshold comes from the generated door.
4. Evidence `evidence/m2-first-orchestration/<ts>/` — the spec id + commit, the action result (url, title, byte count), the generated-door verdict, exit code. Evidence file is the acceptance artifact.

## Acceptance (from the issue)

- `.t27` spec drives one real browser action — the adapter holds no thresholds of its own; changing the spec changes behavior.
- Evidence generated — file present, names spec commit and action result.
- No Good Time regression — the Good Time Railway tenant is untouched; nothing in this repo writes to it (M0 blast radius, `docs/EXTRACTION_AUDIT.md` §8).

## Order of work

1. M1 lands (push + CI green) — the vertical slice rides the same CI.
2. Spec first: `open-read.t27` with tests; `make check-specs` green.
3. Adapter second, kept dumb; its only code paths are transport and mapping errors.
4. Run against a loopback-served fixture page (no external network, no credentials, no login state).
5. Evidence written; commit "M2: first orchestration" with the evidence path in the message.

## Explicit non-goals for M2

- No password flows, no guard-by-place pages (bank/mail/payment): the task page is a loopback fixture.
- No reels publish; publish stays owner-gated (M0 boundary).
- No multi-tenant anything.

## Risks

- `t27c gen-ts` door shape may not fit an async CDP transport — the adapter bridges, never extends the door.
- CDP port recovery (open question) — for M2 the controller owns the port lifecycle; not spec territory yet.
