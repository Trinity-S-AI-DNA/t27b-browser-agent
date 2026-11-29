# ISSUE: T27B_BROWSER_AGENT_M0

- GOAL: Inventory AI-browser assets in `999-multibots-telegraf` and prepare
  extraction into `Trinity-S-AI-DNA/t27b-browser-agent`.
- SCOPE IN: browser automation, agent orchestration, MCP integrations, reels
  capability, mini app UI, evidence and publish gates.
- SCOPE OUT: secrets copying, breaking the Good Time bot, premature full
  rewrite.
- OUTPUT: `docs/EXTRACTION_AUDIT.md`, `audit/inventory.json`.
- ACCEPTANCE:
  1. all browser capabilities classified,
  2. orchestration flows mapped to `.t27`,
  3. reusable components identified,
  4. secrets excluded,
  5. Good Time impact assessed.

Sequence after M0: bootstrap -> `.t27` orchestration -> first browser E2E.

## M0 close-out (2026-11-30)

- Audit complete: `docs/EXTRACTION_AUDIT.md`, `audit/inventory.json`
  (137 components from 4 areas, 22 flows), commits `25be2c5`, `c442774`,
  `3109abe` on `main`.
- Gates green: `make audit`, `make check-specs`, source worktree clean at
  `4383ec94fa5b0e164d1a4c293f2b63398ea0407a`, no secret values in artifacts.

## M1 gate — prepared, NOT executed (owner approval required)

Remote `Trinity-S-AI-DNA/t27b-browser-agent` verified absent (GitHub API 404
on 2026-11-30). On owner approval, the exact sequence:

```sh
gh repo create Trinity-S-AI-DNA/t27b-browser-agent --private \
  --description ".t27-native AI browser agent: one real per-user browser, spec-first"
git remote add origin git@github.com:Trinity-S-AI-DNA/t27b-browser-agent.git
git push -u origin main   # main at push time; M0 close-out head was c93c7b6
gh run watch              # acceptance: CI green (builds t27c from upstream)
```

Acceptance: remote exists, `gh api repos/Trinity-S-AI-DNA/t27b-browser-agent --jq .default_branch` = `main`, remote HEAD = local `main` at push time (M0 close-out head `c93c7b6` plus any docs commits pushed with it), CI green, no secrets pushed (audit artifacts carry env-var names only).

Then M2 per `docs/M2_PLAN.md`.
