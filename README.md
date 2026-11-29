# t27b-browser-agent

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

## Status

- M0 audit in progress: `docs/EXTRACTION_AUDIT.md`, `audit/inventory.json`.
- Source: `999-multibots-telegraf` (audit snapshot recorded in the inventory).
- Remote `Trinity-S-AI-DNA/t27b-browser-agent` is created and pushed only with
  the owner's approval (GODMODE gate 1).

## Constraints

- No secrets copied from the source repository: names only, never values.
- The Good Time bot and every other production bot on
  `999-multibots-telegraf` (Railway) must stay untouched.
- One task per issue, artifact plus tests plus evidence, or it is not done.
