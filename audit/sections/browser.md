# Browser Audit Findings

## Summary

This audit documents the browser automation capabilities, flows, and guardrails for the `t27b-browser-agent` extraction project. The scope covers browser automation, agent orchestration, MCP integrations, the browser tool registry (11 tools), per-user browser profile, CDP loopback, session management, guard.ts rules, password entry via `/api/browser/type` (human-only), cookie export, and logins listing. Scope explicitly excludes secrets copying, breaking the Good Time bot, and premature full rewrite.

## Classification Vocabulary

Each inventory item is classified as one of:
- **REUSE** — Use as-is; no migration needed
- **ADAPT** — Modify for t27 context
- **REWRITE_AS_T27** — Rewrite as a .t27 spec
- **DO_NOT_MIGRATE** — Do not migrate; keep as-is with guardrails

All items in this inventory are classified **REUSE** or **DO_NOT_MIGRATE**; none are **ADAPT** or **REWRITE_AS_T27** since the existing tooling and guardrails are preserved.

## 7 Flows Covered

| Flow | Description |
|------|-------------|
| **person-takes-wheel** | Human takes control of the browser; agent steps back; human operates directly; agent monitors. Core safety mechanism: one pilot at a time, visibility between human and agent. |
| **agent-asks-input** | Agent encounters password/code field; places cursor; human inputs via `/api/browser/type` panel. Human types, agent never types passwords via `browser_type`. |
| **guard-by-place** | Guard.ts enforces human permission at specific page place; click/type/input require recent permission at that exact place. Guard is by place, not by action; 5-minute window. |
| **session-close-vs-profile-delete** | Distinguishes `DELETE /api/browser/session` (kills session, leaves logins) from `DELETE /api/browser/profile` (wipes profile entirely). Profile on Railway tome; without tome, redeploy wipes all logins. |
| **cookie-export** | Exports cookies via `POST /api/browser/cookies`; human-only; sites and counters in response, never values. Cookies exported as file download; human-driven; no storage in logs. |
| **logins-listing** | Lists logins by network name via `browser_logins`; only network + state returned, never credential values. Network names only (auth_token, li_at, etc.); values dropped first step; output: network + count. |
| **cdp-loopback** | CDP port 9222 loopback inside pod; agent reads cookies/state but acts only within loopback; never published outward. Port 9222 listens on 127.0.0.1; all cookie access stays inside pod. |

## Inventory Highlights

### REUSE Items (13)

**Tool Registry (11 tools):**
- `browser_status` — Reports browser process status and availability
- `browser_open` — Opens new tab/window with per-user profile and live login state
- `browser_read` — Extracts page content as markdown, plain text, or links
- `browser_screenshot` — Captures page screenshot (JPEG/PNG/WebP); optional fullPage and annotate
- `browser_click` — Clicks element by snapshot ref; guard-by-place enforced
- `browser_evaluate` — Evaluates JavaScript in page's main world; CDP loopback
- `browser_close_tab` — Closes tab; preserves per-user profile and cookies
- `browser_ask_permission` — Requests permission for browser action; guard.ts 5-min window
- `browser_ask_input` — Agent places cursor; human inputs via `/api/browser/type` panel
- `browser_logins` — Lists logins by network name; only network + state, never values
- `cookie_export` — Exports cookies via `POST /api/browser/cookies`; sites + counters only

**Rules & APIs:**
- `guard_ts` — Place-based guard: human permission within last 5 minutes at specific page/place; governs click, type, input
- `session_management` — Per-user browser sessions; `telegram_id` is primary key in `browser_sessions` table

### DO_NOT_MIGRATE Items (1)

- `browser_type` — Types text into focused element; **CLAUDE RULE**: Passwords must be entered by human via `/api/browser/type`, never by agent `browser_type`. Agent only places cursor; human types.

## Key Guardrails

1. **Passwords human enters only**: Two paths, both only his hands: in the stream or via `POST /api/browser/type` panel. Agent never navigates to `chrome://`, `chrome-extension://`, `devtools://` (`agentMayOpen` in `guard.ts`).

2. **Guard by place, not by action**: On bank, on mail, on payment page — click, text entry and code execution require permission granted by human within last 5 minutes at that specific place.

3. **Not readable address**: "We don't know where we are" must not be an answer that permits acting.

4. **One per person**: `telegram_id` is primary key in `browser_sessions`. Basis for safely unfastening profile lock.

5. **CDP outward not published**: Who reached CDP can read all cookies and act as person. Port 9222 listens only loopback inside pod.

6. **Close ≠ forget**: `DELETE /api/browser/session` kills session but leaves logins; `DELETE /api/browser/profile` wipes profile. These two doors cannot be collapsed.

7. **Input transfers en bloc — two roads, and the difference is the key point**: Passwords — only via password manager INSIDE pod (Bitwarden), which person self-unlocks in window: mimo us. Cookies — file export via `POST /api/browser/cookies`: only person (agent key = refusal), nothing stored and not written in log, in response — sites and counters, not values. Chromium password storage disabled: without keyring any browser reader could read any. Agent does not open `chrome://`, `chrome-extension://`, `devtools://`.

## Open Questions

1. How to handle browser profile persistence across agent restarts without Railway tome?
2. What is the exact boundary for "place-based" guard permission — does page navigation reset the 5-minute window?
3. Should `browser_ask_input` be classified differently when the field is not a password?
4. How to audit cookie export without storing values in any log or intermediate storage?
5. What is the long-term migration path from `browser_type` to `/api/browser/type` human-only flow?
6. Can the TOOLS registry be generated from `.t27` specs instead of hand-maintained?
7. How to handle browser session recovery when CDP loopback port 9222 is recycled?

## Good Time Impact

Documentation of existing browser automation capabilities and flows. Ensures no secrets (values, tokens, passwords) are copied or stored. Supports merged classification vocabulary (REUSE | ADAPT | REWRITE_AS_T27 | DO_NOT_MIGRATE). No Good Time bot actions are broken or modified. Scope excludes secrets copying, premature full rewrite, and any action that would break the per-user browser profile model. Impact limited to documentation, reclassification of existing capabilities, and identification of migration paths that respect existing guard.ts rules and per-user profile model.