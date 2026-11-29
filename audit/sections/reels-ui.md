# Section: Reels capability & Mini App UI

Source: `999-multibots-telegraf` @ `4383ec94fa5b0e164d1a4c293f2b63398ea0407a` (worktree `.agents/worktrees/dsh-0d19cabd-a370`, read-only). All `loc` measured with `wc -l`. No secret values — API door and env var NAMES only.

## 1. Reel pipeline map (photo → studio frame → voice → lipsync → video out)

| # | Step | Files (as implemented today) | `.t27` target |
|---|------|------------------------------|----------------|
| 1 | Photo in / face source | `player/src/lib/photoActions.ts` (82); `render/src/agent/tools.ts` `image_edit` (L1986); `render/kie-image.ts` `editImage` (L375, gpt-image-2-5 on Kie) | `player/src/spec/photo-actions.t27`; `render/src/spec/owner-studio.t27` |
| 2 | Studio frame (STUDIO before speaking) | `render/src/spec/owner-studio.t27` (75; prompts live ONLY here); `render/src/owner-studio.ts` (39; `STUDIOS`/`studioPrompt`, **no importers — unwired**); `render/src/agent/studio-shots.ts` (107; wide/medium/close cut from the source photo); `render/src/agent/kie-edit-model.ts` (10) | `render/src/spec/owner-studio.t27` — spec header says the host tool serving every client is **not written yet** |
| 3 | Voice | `render/src/agent/tools.ts` `audio_generate` (L2551); `render/src/agent/voice-clone-speak.ts` (428; owner's generated voice, `OWNER_VOICE_REF_URL`); `render/src/agent/lead-voice.ts` (370; client clone `crm_voice_clone` or real voice notes cut on pauses; `VOICE_CLONE_KEY`/`VOICE_CLONE_URL`) | `render/src/spec/crm-story-reel.t27` (v4: no-clone path ~218 tokens); Kie has NO speech cloning — clone rides the VOICE_CLONE doors |
| 4 | Lipsync | `render/src/agent/tools.ts` `lipsync_generate` (L2970; model allow-list `LIPSYNC_MODELS`, default `kie/kling/ai-avatar-standard` = whole voice up to 30 s in ONE pass; charged per audio second, refund `lipsyncRefundWords`); `render/src/agent/lipsync-voice.ts` (418); loopback door `POST /api/generate/lipsync` served by `render/render-server.ts` (13555) **and** `src/core/ai-server/lipsync-adapter.ts` (199); `src/core/lipsync/` (async-lipsync-manager 954, orchestrator 200, index 145, validateImageUrl 96 + `providers/` incl. `kie-veed-fabric`, `sync-lipsync`, `replicate-kling`, `fal-*`); `src/core/kling/` (index 195 + `kling.ts` 21) | `render/src/spec/crm-story-reel.t27` (per-second price); `agent-media-kie.t27` contracts |
| 5 | Cut + render (Remotion → mp4) | `render/src/agent/tools.ts` `reel_render` (L3233); compositions: `StoryReel.tsx` (453), `SplitTalkingHead.tsx` (1314), `NoirReel.tsx` (416), `LeelaPlanReel.tsx` (1002), plus legacy `PromoReelV2/V3`, `RelaunchReel`, `TrinityBlogReel`; `render/src/split-reel-plan.ts` (635; segments/props) | `render/src/spec/split-reel.t27` (943; yellow word per cut rhythm), `crm-story-reel.t27`, `plan-reel.t27` |
| 6 | Orchestration as ONE call | `render/src/agent/story-reel-tool.ts` (1598; `story_reel` L1089); `story-template.ts` (1967; template store, job table, heartbeat, sweep); `split-reel-tool.ts` (684; `split_reel` L318); `crm-story-tool.ts` (678; `crm_story_reel` L104, `my_story_reel` L584); `plan-reel.ts` (333) + `plan-tools.ts` (497) | `crm-story-reel.t27` (2113 + test 2450), `split-reel.t27` (+ test 1554), `plan-reel.t27` (262 + test 127) |
| 7 | Analyze (reverse) + delivery | `render/src/agent/reel-analyze.ts` (351; `reel_analyze` L333, ffmpeg+whisper+vision, decodes by bytes → SSRF-tested); `story-card.ts` (135; `tg_send_video` gift card) | `split-reel.t27`; delivery card in `crm-story-reel.t27` |

All four reel specs and `browser-tab-strip.t27` / `browser-viewer-boot.t27` carry `.gen.ts` copies (some `.logic.ts`, `.mutants.json`, `.controls.json`) and sibling `<id>.test.ts` files — they extract spec + gen + test together, values imported, never hand-copied numbers.

**Registry fact that binds everything:** all reel tools AND all 11 `browser_*` tools live in one shared registry `render/src/agent/tools.ts` (5062 loc, 33 tools) that is also served outward via `/mcp`. Its regex at L4924 hides `crm_story_reel`/`my_story_reel` from outward MCP (measured ~550 tokens/call, comment L4917–4919). The extraction cut must keep or re-specify that hiding rule.

**Legacy providers:** `src/core/lipsync/providers/` still carries fal/Replicate/sync providers; owner decision 2026-10-03 (kie-only): Kie is THE provider — those are drop candidates, Kie paths extract.

**Overlap note:** `src/reels-mcp/` (`main.ts` 14, `server.ts` 549) wraps reel logic as a stdio MCP server — another auditor's area; likely duplicates `reel_analyze`/`split_reel` surfaces.

## 2. Mini App UI inventory (`apps/vibee-editor/player/src/`)

Structure: `pages/`, `components/`, `hooks/`, `lib/`, `atoms/`, `spec/`, `harness/`, `styles/`. Dictionary rule verified: UI text only via `atoms/language.ts` (6336 loc; `getInitialLanguage` returns `'en'` unless the browser asks Russian). All five audited pages import `useLanguage`; `Browser.tsx` holds `const { t, lang } = useLanguage()` at L103 with 59 `t.*` lookups.

### Agent-specific (moves to `ui/miniapp`)

| Page/component | loc | Purpose | Doors (names only) |
|---|---|---|---|
| `pages/Browser.tsx` | 746 | Live view of the person's own browser (`/live/` stream + WS), tab strip, desks, login import, site rules, person-typing sheet, take-the-wheel; state machine on `view.state`, `embedded = canEmbed(viewUrl)` | via `lib/remoteBrowser.ts`: `/api/browser/session`, `/api/browser/profile` (erase), `/api/browser/screen`, `/api/browser/strip`, `/api/browser/desks`, `/api/browser/scenarios`, `/api/browser/sites`, `/api/browser/type` (HUMAN-ONLY typing door, agent key → 403), `/api/browser/wheel`, `/api/browser/decide`, `/api/browser/choose`, `/api/browser/cookies`; stream `ws /live/` |
| `pages/Browser.contract.test.ts` / `Browser.responsive.test.ts` | 181 / 169 | Screen decisions as plain functions (app has no React render lib; tests read source) | — |
| `lib/remoteBrowser.ts` | 771 | Every browser door + session views, approvals, `walkMyAccounts` | all doors above |
| `lib/remoteBrowserUi.ts` | 50 | `BROWSER_BUTTONS` (close keeps logins / forget destroys profile), `tapWipe` (wipe takes two taps; first never wipes) | — |
| `lib/browserFit.ts` | 66 | Refit thresholds (`askFor`, `worthRefitting`, `REFIT_DEBOUNCE_MS`) — numbers → spec-first | — |
| `lib/frameTouch.ts`, `atoms/agentWorking.ts` | 18 | Touch inside the frame; "agent is driving" atom | — |
| `pages/Chat.tsx` | 1387 | Agent chat + client widgets (`clientWidgetsAtom`), voice mode, queued sends | `/api/agent/chat`, `/api/agent/history`, `/api/tg/proposal/confirm`, `/api/tg/proposal/cancel` |
| `pages/AgentDashboard.tsx` | 341 | Per-agent dashboard: history, acceptance, skills, avatars | `/api/agent/history`, `/api/agents/acceptance`, `/api/agents/avatars` |
| `components/Crm/StoryReelPanel.tsx` | 647 | "Reel-story" panel in the CRM client card (`crm_story_reel`) | `/api/crm/*` (prefix in `lib/crm.ts`; exact routes not enumerated) |
| `components/Story/MyStoryWidget.tsx` | 225 | Client's own reel page (`?start=app_story` → `my_story_reel`) | `/api/crm/*` |
| `lib/photoActions.ts` | 82 | Photo pick/upload (face source) — has own spec `player/src/spec/photo-actions.t27` | — |
| `atoms/language.ts` | 6336 | Dictionary (rule carrier) | — |

### Platform-generic (stays; documented)

- `pages/Agents.tsx` (341) — marketplace listing from `packages/vibee-atoms/agent-marketplace` (`MARKETPLACE_AGENTS`, `MARKETPLACE_ECONOMY`); doors `/api/agents/acceptance`, `/api/agents/avatars` via hooks.
- `pages/Crm.tsx` (1291) — CRM shell: level switch/dashboard, `crmShows`, phone query, auto panel; only its StoryReelPanel is reel-specific.
- Shared spec bank: `render/src/spec/` holds **39 `.t27` specs** (recounted `ls *.t27 | wc -l`; earlier 41 was a miscount). Reel/browser ones extract (split-reel 943, crm-story-reel 2113, owner-studio 75, plan-reel 262, agent-media-kie 102, agent-neuro-kie 196, browser-tab-strip 245, browser-viewer-boot 158, app-tabs 182); the rest (ball-board, course-*, engage-desk, hive-*, reddit-desk, mail-push, tri-*, …) are platform. `course-chat` proves the copy-from-bank pattern: only `.gen.ts` + `.test.ts` sit in the host, no local `.t27`.

## 3. What moves to `ui/miniapp`

Browser tab + its libs/tests, person-typing sheet, tab strip per `browser-tab-strip.t27`, viewer boot per `browser-viewer-boot.t27`, `app-tabs.t27` (fork/parameterize), Chat with widget layer, AgentDashboard, StoryReelPanel + MyStoryWidget, `language.ts`, `photoActions.ts` + its spec. Values from `.gen.ts` copies; thresholds in `browserFit.ts` become a `.t27` spec before the move.

## 4. Open questions

1. **owner-studio host tool unwritten** — `src/owner-studio.ts` (39) has no importers; spec header says the per-client tool doesn't exist. Build it in `t27b-browser-agent` as the first spec-first task? Which bank owns the spec?
2. **Registry cut** — one 5062-line `tools.ts` mixes reels, browser, CRM, skills, money. Copy-and-delete, or extract a reel+browser subset? The outward-MCP hiding regex (L4924) must survive.
3. **Two lipsync hosts** — `render-server.ts` and `src/core/ai-server/lipsync-adapter.ts` both serve `/api/generate/lipsync`. Standalone repo: carry which, or call the render host as a service?
4. **`src/reels-mcp/` overlap** — who reconciles it with the `render/src/agent/` tool surfaces (another auditor's file)?
5. **Wallet** — prices in `pricing.ts` (369) + `billing-shared.ts` (1151) charge the single live wallet (`user_tokens`, render Postgres, decision 2026-09-20). Does the standalone repo share it or run its own ledger? All numbers spec-first either way.
6. **`ui/miniapp` scope** — full mini app copy (incl. platform Crm/Agents) or slim browser-agent shell + chat + reel widgets?
7. **Spec ownership** — host copies specs from the central bank (`course-chat` is gen-only). Does `t27b-browser-agent` copy from the bank the same way, and who owns updates?
