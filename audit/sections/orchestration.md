# Orchestration & MCP Integrations

Source: `999-multibots-telegraf` @ `4383ec94fa5b0e164d1a4c293f2b63398ea0407a`
(worktree `/Users/playra/999-multibots-telegraf/.agents/worktrees/dsh-0d19cabd-a370`, read-only).
Every number below was measured from the file named; no secret values appear — only
mechanism and env-var **names**. Companion machine-readable inventory:
`audit/inventory-orchestration.json`.

## 1. What is here

The agent orchestration core lives in `apps/vibee-editor/render/src/agent/` —
**313 files, 120,899 lines** (`wc -l` over the directory; full per-file list kept
during the audit). The orchestration itself is a handful of files; the rest are
domain tools and their tests:

| Piece | File | loc | Role |
|---|---|---|---|
| Turn engine | `agent/chat.ts` | 3,515 | step loop, events, stop/abort checks, provider streaming, prompt builders |
| Tool registry | `agent/tools.ts` | 5,062 | `TOOLS` (line 1473), `TOOLS_BY_NAME` (4852), `COMPACT_TOOLS=/^(crm_\|tg_\|soul_\|browser_)/` (4914), `DIRECT_CALL_ONLY` (4962), `toOpenAITools` (5022), `toMcpTools` (5056) |
| `/mcp` gateway | `agent/routes.ts` | 2,129 | GET connection card, POST JSON-RPC 2.0, `resolveIdentity`, game-token scope |
| A2A sibling | `agent/a2a.ts` | 498 | measured only; same key mechanism |
| Provider layer | `agent/provider*.ts` | 1,280 | provider chain, rotation, breaker |
| Dispatch helpers | `agent/tool-{content,charges,refusal,args}.ts` | 242 | heartbeat, charging, refusal, args |
| Lane routing | `src/services/agentLanes.ts` | 368 | runs turns outside the Telegraf polling loop |
| Stop | `src/services/agentStop.ts` + `agentStopRemote.ts` | 170 | word marker + the remote press |
| Spend safety | `src/services/agentTurnSpend.ts` | 134 | side-effect tools never replay |
| Attachments | `src/services/agentAttachments.ts` | 628 | Telegram attachments → one text line each |
| Agent hive | `src/core/bot/agentHive/` (8 files) | 1,968 | one bot per catalogue agent; chain laws already spec-driven |
| Reels MCP | `src/reels-mcp/{server,main}.ts` | 563 | thin glue over compiled `.t27` gates |
| Domain tools | `agent/` rest | ~45,000 | crm-* alone = 15,391 |
| Tests | `agent/*.test.ts` | 27,909 | invariant pins → future spec vectors |

## 2. Orchestration flow map → `.t27` spec targets

| Flow | Today (where) | Proposed spec target in t27b |
|---|---|---|
| Turn loop | `chat.ts`: `for step < MAX_STEPS=8`; per-step `signal.aborted` check, then `stopRequested(pool, telegramId, turnStartedAt)` (from `agent/agent-stops.ts`, 101); event union `ход/провайдер/размышление/текст/инструмент/ждём/результат/готово(code:step_limit)/ошибка(no_answer\|model_failed\|internal)` | `specs/orchestration/turn-loop.t27` (step limit, event vocabulary, check order) |
| Tool call | `chat.ts` `dispatchToolCall`: unknown → refuse; `DIRECT_CALL_ONLY` → refuse ("только напрямую, через /mcp": `club_cash_month`, `botfather_main_app`, `ball_work_push`, …); `ToolDenial` per-tool reasons; `countInitDataToolCall` accounting; `withHeartbeat` yields `ждём` every `TOOL_HEARTBEAT_MS=15_000`; tool failure returns as RESULT, not throw | `specs/orchestration/tool-dispatch.t27`, `specs/orchestration/tool-heartbeat.t27`, `specs/orchestration/tool-registry.t27` |
| Permission ask | `browser_ask_permission` (place guard: bank/mail/payment need human permission from the last 5 min; unreadable URL = sensitive — `src/browser/guard.ts`, browser area); `browser_ask_input` waits ≤120 s, human types via `POST /api/browser/type` (agent key → 403); `COMPACT_HIDDEN` excludes `browser_ask_permission` from compact kits | `specs/orchestration/permission-ask.t27` (ask/wait/timeout); guard itself stays with the browser area |
| Stop / interrupt | local: `stopOwnerRun` + aborted fetch (watched turns); remote: `agentStopRemote.ts` writes the stop to the render (`STOP_TIMEOUT_MS=10_000`, retry after `STOP_RETRY_AFTER_MS=3_000`, never throws, `StopWhy='nobody'` is the only all-clear); turn reads `stopRequested` once per step, unreadable flag ⇒ "no stop", only turns started before the press stop; `STOPPED_BY_OWNER` word marker (`agentStop.ts`) crosses into `classifyAgentFault` | `specs/orchestration/stop-interrupt.t27` (when a stop counts, what a blip means, no-replay) |
| Spend cap | `tool-charges.ts` `registerChargingTools` — dry run refuses priced tools; `validateTokenPricing` (`tools.ts:726`); on failure `markTurnTools` attaches used tools via `Symbol.for('vibee.agent.toolsUsed')`; `agentTurnSpend.ts` `SIDE_EFFECT_TOOL=/^(image_generate\|image_edit\|audio_generate\|video_generate\|reel_render\|invoice\|tg_send)/` forbids replay (2026-09-20 double-render incident: 170 s render replayed → double charge) | `specs/orchestration/retry-side-effect.t27`, `specs/orchestration/spend-cap.t27` |
| Lane routing | `agentLanes.ts`: one run per key (`biz:<conn>:<chat>`, `dm:<chat>`, `crm:<owner>`); burst = one turn after `quietMs` since last item, never more than `capMs` since first; items during a run form ONE follow-up batch; `exclusive` lanes in order; global `maxConcurrent` (default 6, `AGENT_LANES_MAX`) FIFO; jobs never throw; `drain` (`SHUTDOWN_DRAIN_DEFAULT_MS=25_000`). Motivation is measured: pickup lag p90 13.5 s, max 126 s, once 234 s; `pre_checkout_query` dies at 10 s inside polling | `specs/orchestration/turn-lanes.t27` |
| Provider failover | `chat.ts` `streamModel`: `providerLoop`, key rotation past `keyWideRefused`, `RETRY_DROPPED_STREAM=1`, `PROVIDER_CEILING_MS=120_000`, `PROVIDER_SILENCE_MS=60_000`, `EMPTY_ANSWER_ERROR`, `ANSWER_NOW_NUDGE`, `REPEAT_REFUSED`, honest `NO_PROVIDER_LEFT` fail-closed | `specs/orchestration/provider-failover.t27` |
| MCP auth + dispatch | `routes.ts`: `resolveIdentity` order — editorial → chat identity → server key + explicit `telegram_id` query (`^\d{5,15}$`, no default-to-owner) → `X-Agent-Key` header hashed lookup in `agent_keys WHERE revoked=FALSE`; DB error ⇒ null ⇒ 401 (fail-closed, never grants); Bearer game token scoped to `GAME_TOKEN_TOOLS=['whoami','hive_pulse']` (consent reasons; the board moved to `https://app.t27.ai/queen/`); JSON-RPC `-32600` envelopes; id-less notifications answered | `specs/mcp/gateway.t27`, `specs/mcp/identity.t27` |
| Memory keys | `agent/chat-memory.ts` (992): one memory per agent, `self` vs `tab<kind>` (skill `bot-chat-order`) | `specs/orchestration/memory-keys.t27` |
| Attachment line | `agentAttachments.ts`: `[attached image: …; mime=…; url=…]` — same convention as the mini app's `messageContentForAgent`, pinned by `agent-attachments.test.ts`; Telegram file URL never leaves the module | `specs/orchestration/attachment-line.t27` |

## 3. MCP inventory

| Server | Transport | Exposes | Gates | Auth (mechanism names only) | Path |
|---|---|---|---|---|---|
| **vibee-render `/mcp`** — the agent MCP | HTTP POST JSON-RPC 2.0; GET returns a public connection card (`'MCP поверх JSON-RPC 2.0'`, methods `initialize/tools/list/tools/call`); `Accept: text/event-stream` → 405 `Allow: POST` (no SSE transport) | The whole `TOOLS` registry via `toMcpTools` (line 5056) — same schema the models see, so browser tools ship to yesterday's connections automatically; game tokens scope to `whoami`+`hive_pulse` | identity resolution + fail-closed 401; `DIRECT_CALL_ONLY` unreachable by plain calls; charging dry-run | `X-Agent-Key` header (hashed in `agent_keys`, `revoked` flag); optional Bearer game token; server key + explicit `telegram_id` query | `apps/vibee-editor/render/src/agent/routes.ts` (only `/mcp` handler found — grep over `apps/vibee-editor/render/src`) |
| **reels** (V1) | stdio (`bun run src/reels-mcp/main.ts`) | `reels_brief, reels_storyboard, reels_assets, reels_render, reels_publish` | api-key-gate, confirm-gate, dry-run-gate, circuit-breaker, forbidden-terms — **every rule compiled from `.t27`** (`specs/port/reels/*.t27` → `src/spec/*.logic.ts` wasm); publish BLOCKED in V1 → `{stage:'owner-approval-required'}` | API key via `KEY.API_KEY_ENV_NAME` env var; stdio owner-machine is the exempt path (`pathExempt=true`; an HTTP front would pass `false`) | `src/reels-mcp/server.ts` (549) + `main.ts` (14) |
| inngest-dev / inngest-prod (client config) | http (Railway `/mcp` URL) / stdio (`npx tsx src/inngest_app/mcp-rest-proxy.ts`) | Inngest ops tools for Claude Code clients | — | `INNGEST_SIGNING_KEY` env var (name only) | `.mcp.json` |

Gateway = `apps/vibee-editor/render/src/agent/routes.ts`; `/a2a` (`agent/a2a.ts`)
shares the same key mechanism and revocation hint ("POST /mcp или /a2a. Отзыв:
DELETE /api/agent/keys/"). **Docs are stale**: `MCP_INTEGRATION_REPORT.md` and
`MCP_SETUP_GUIDE.md` are both dated 2025-11-04 and describe only the Inngest
dev-server experiment (test functions `testSimpleFunction` etc.); the guide itself
admits the HTTP endpoint may not exist. Neither mentions the current gateway,
reels server, or browser tools → recommend **drop**, not port.

## 4. Spec-first vs extracted infrastructure

**Spec-first** (rules and numbers move into `.t27` before any port):
turn-loop step limit and event contract; tool-dispatch refusal ladder and
`DIRECT_CALL_ONLY` set; compact-kit visibility (`COMPACT_TOOLS`/`COMPACT_HIDDEN`
with the named token budget); lane discipline (`quietMs/capMs/maxConcurrent/exclusive/drain`);
retry-side-effect list + no-replay; stop semantics (blip ⇒ no stop, started-before,
no-replay); provider failover ceilings + fail-closed answer; `/mcp` identity order
and scope allowlists; heartbeat interval; attachment-line convention; charging
gates. Precedents already in-repo: `src/core/bot/agentHive/rules.ts` (spec's
`agent-hive-group.t27` runs via generated `.logic.ts`; hand-retyping removed
2026-10-09) and all of `src/reels-mcp/server.ts` ("thin glue over compiled `.t27`
gate logic", `t27-plumbing` comments separating transport from rules).

**Extracted infrastructure** (port as plain code, no numbers inside): the
async-generator wrappers (`withHeartbeat`, `withTurnEnd`, `dispatchToolCall`),
the lane queue machinery, the stop press plumbing, the JSON-RPC envelope code,
`toolContentForModel` (media never base64 to the model), `.mcp.json`-style client
config.

**Reference** (stays with the Telegram platform / other audit areas): `agentHive/`
(bot-per-agent management, Managed Bots, @BotFather dependency — its *rules* are
already spec-owned, so nothing to port but the pattern), domain tool bodies
(crm-*, story-*, course-*, … — each is its own extraction decision), and the
browser-tool definitions (`agent/web-tools.ts`, 436 — guarded by the browser area).

**Drop**: the two stale MCP docs (2025-11-04).

## 5. Why this matters in production

Every bot conversation on the render service runs through `chat.ts` scheduled by
`agentLanes.ts`; without lanes, polling-loop blocking cost measured p90 13.5 s and
once 234 s of pickup lag — and `pre_checkout_query` dies at 10 s, so lane routing
is payment-affecting. `/mcp` serves external agents at
`https://vibee-render-production.up.railway.app/mcp` from the same registry the
models use. Charging gates protect the `user_tokens` wallet on every priced tool;
the heartbeat keeps streams alive through 2-minute renders; the Stop press must
reach unwatched server turns; and `SIDE_EFFECT_TOOL` replay suppression is live
money protection after the 2026-09-20 double-render incident.

## 6. Open questions (block spec writing, not extraction)

1. Step limit (8) vs lane deadline (~420 s): which spec owns their interplay?
2. Provider layer: t27b scope or host infra? (`provider-choice.ts` 98 and
   `provider-breaker.ts` 259 heads not read this pass — verify before porting
   their thresholds.)
3. Does the `/mcp` gateway itself move to t27b, or stay as extracted infra with
   only `specs/mcp/*.t27` rules ported?
4. `a2a.ts` (498, unread): port or drop under own-language-first?
5. Where is the compact-kit token budget measured (CLAUDE.md names ~7,000 tokens
   of schema) so it can become a spec value?
6. Hive confirmed platform-resident? Chain laws already live in
   `gHashTag/t27` `specs/automation/agent-hive-group.t27`.
