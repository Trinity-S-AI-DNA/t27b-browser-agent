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
