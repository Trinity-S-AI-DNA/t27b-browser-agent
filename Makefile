.PHONY: audit check-specs help

help:
	@echo "audit       - verify audit artifacts exist and are valid JSON"
	@echo "check-specs - compile every .t27 spec under specs/"

audit:
	@for f in audit/inventory*.json; do \
		node -e "JSON.parse(require('fs').readFileSync('$$f','utf8'))" || exit 1; \
	done
	@echo "audit json ok"

check-specs:
	@for f in $$(find specs -name '*.t27'); do t27c check $$f || exit 1; done
	@echo "specs ok"

check-fmt:
	@true
