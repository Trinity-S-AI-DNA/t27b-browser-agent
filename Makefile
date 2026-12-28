.PHONY: audit check-specs m2-e2e m3-click-e2e person-browser help

help:
	@echo "audit         - verify audit artifacts exist and are valid JSON"
	@echo "check-specs   - compile every .t27 spec under specs/"
	@echo "m2-e2e        - run the M2 first end-to-end browser task (needs a local Chromium; set CHROME_BIN)"
	@echo "person-browser - regenerate the rules of the person's browser and test it (CHROME_BIN)"
	@echo "m3-click-e2e  - run the M3 guard-by-place click task (needs a local Chromium; set CHROME_BIN)"

audit:
	@for f in audit/inventory*.json; do \
		node -e "JSON.parse(require('fs').readFileSync('$$f','utf8'))" || exit 1; \
	done
	@echo "audit json ok"

check-specs:
	@for f in $$(find specs -name '*.t27'); do t27c check $$f || exit 1; done
	@echo "specs ok"

# M2 first end-to-end task (issue T27B_BROWSER_AGENT_M2_FIRST_ORCHESTRATION).
# Regenerates the door AND the logic judge from the spec, so a stale
# committed artifact fails loudly.
m2-e2e: check-specs
	@t27c test-report specs/browser/open-read.t27 | tail -4
	@t27c gen-ts specs/browser/open-read.t27 > specs/browser/open-read.gen.ts
	@t27c gen-logic specs/browser/open-read.t27 > specs/browser/open-read.logic.ts
	@node services/browser-controller/run-m2.mjs

# M3 guard-by-place click task (issue T27B_BROWSER_AGENT_M3_CLICK).
# Same pattern as M2: regenerate the door (constants) and the logic module
# (fn bodies) from the spec first, so a stale committed artifact fails
# loudly; then run both scenarios (positive click and guard-negative) and
# write evidence under evidence/m3-click-guard/. The verdict comes from the
# generated judge, never from hand-written JS.
m3-click-e2e: check-specs
	@t27c test-report specs/browser/click.t27 | tail -4
	@t27c gen-ts specs/browser/click.t27 > specs/browser/click.gen.ts
	@t27c gen-logic specs/browser/click.t27 > specs/browser/click.logic.ts
	@t27c gen-logic specs/browser/open-read.t27 > specs/browser/open-read.logic.ts
	@node services/browser-controller/run-m3.mjs

# M3 dev-loop (issue T27B_BROWSER_AGENT_M3_DEV_LOOP).
# Cycle: file_change -> reload -> probe -> screenshot -> diff -> verdict.
# Same regeneration-first pattern: door + logic judge are re-emitted from
# the spec on every run, so a stale committed artifact fails loudly.
m3-devloop-e2e: check-specs
	@t27c test-report specs/browser/dev-loop.t27 | tail -4
	@t27c gen-ts specs/browser/dev-loop.t27 > specs/browser/dev-loop.gen.ts
	@t27c gen-logic specs/browser/dev-loop.t27 > specs/browser/dev-loop.logic.ts
	@node services/browser-controller/run-m3-devloop.mjs

# The person's browser: the app's window and the agents' hands on one Chromium.
person-browser: check-specs
	@t27c gen-ts specs/browser/person-browser.t27 > specs/browser/person-browser.gen.ts
	@t27c gen-logic specs/browser/person-browser.t27 > specs/browser/person-browser.logic.ts
	@node --experimental-strip-types --test services/person-browser/person-browser.test.mjs
