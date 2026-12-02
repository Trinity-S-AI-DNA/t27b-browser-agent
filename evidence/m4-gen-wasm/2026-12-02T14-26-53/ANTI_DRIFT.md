# G4 anti-drift (WASM path)

Spec constant DIFF_THRESHOLD_PERCENT 5.0 -> 4.0 (both const decl and assert):
- wat SHA256 (5.0): b2a41deb5f78f48de781237e9f4db1f3d55ec27be889d3d6c0a87cff98b296ed
- wat SHA256 (4.0): ecbbce4790b7e6bcd014f30c7bf100f8b3d3ac3f54a11e9ae2a3fd38201bc6dc
- global in regenerated module: (global $DIFF_THRESHOLD_PERCENT f64 (f64.const 4.0))
- verdicts flip with the spec, harness unchanged:
  - diff_within_threshold(4.1, 5.0) -> PASS (1)   [threshold-5 module]
  - diff_within_threshold(4.1, 4.0) -> FAIL (0)   [threshold-4 module]
- both modules: wat2wasm + wasm-validate OK
A stale hand-edited .wat is caught by RESULT.json sha256_wat vs regenerated.
