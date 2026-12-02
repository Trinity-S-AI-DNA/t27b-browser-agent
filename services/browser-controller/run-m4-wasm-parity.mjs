#!/usr/bin/env node
// M4 gen-wasm G2/G3 harness: verdict parity between the JS judge (gen-logic)
// and the WASM judge (gen-wasm) on the same fact matrix, plus the fail-closed
// proofs. Nothing here is hand-written logic of the spec -- both judges are
// generated artifacts; this harness only feeds the same facts to both.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

const T27C = process.env.T27C;
const SPEC = process.argv[2];
const WAT = process.argv[3];

// 1. The JS judge: the generated ES module, imported verbatim.
const logicPath = process.argv[4];
const jsJudge = await import(logicPath);

// 2. The WASM judge: wat -> wasm via wabt (installed tooling), then instantiate.
execFileSync("wat2wasm", [WAT, "-o", WAT.replace(/\.wat$/, ".wasm")]);
const wasmBytes = await readFile(WAT.replace(/\.wat$/, ".wasm"));
const mod = await WebAssembly.instantiate(wasmBytes, {});
const wasm = mod.instance.exports;
const notEmittedCount = wasm.__NOT_EMITTED_COUNT.value;
const shaWat = sha256(await readFile(WAT));
const shaSpec = sha256(await readFile(SPEC));

// Fail-closed, G3: a partial judge is refused outright -- the runtime that
// needs the whole judge does not probe exports one by one.
const report = {
  spec: SPEC,
  sha256_spec: shaSpec,
  sha256_wat: shaWat,
  not_emitted_count: notEmittedCount,
  wasm_exports: Object.keys(wasm).sort(),
  js_exports: Object.keys(jsJudge).sort(),
  parity_rows: [],
  js_wasm_export_set_equal: JSON.stringify(Object.keys(wasm).sort()) === JSON.stringify(Object.keys(jsJudge).sort()),
  link_fail_cases: [],
  result: null,
};

// The export sets must match exactly, or the two judges are not the same
// judge. The `__`-prefixed names are each artifact's own confession
// mechanics (gen-logic: __DECL_ORDER__/__NOT_EMITTED__; gen-wasm:
// __NOT_EMITTED_COUNT__) and are compared by their semantics below, not by
// name. A difference in the judge fns themselves is the announced set.
const judgeExports = (names) => names.filter((n) => !n.startsWith("__")).sort();
report.js_wasm_export_set_equal =
  JSON.stringify(judgeExports(report.wasm_exports)) ===
  JSON.stringify(judgeExports(report.js_exports));
if (!report.js_wasm_export_set_equal) {
  const jsJ = judgeExports(report.js_exports);
  const waJ = judgeExports(report.wasm_exports);
  const missing = jsJ.filter((n) => !waJ.includes(n));
  const extra = waJ.filter((n) => !jsJ.includes(n));
  report.export_delta = { missing_in_wasm: missing, extra_in_wasm: extra };
}

// The judge's scalars: every fn whose params and return are all scalar.
// The parity matrix runs over these; the announced (NOT EMITTED) ones are
// proven absent from the WASM module by the export check above.
function callWasm(name, args) {
  const fn = wasm[name];
  if (typeof fn !== "function") {
    return { trap: `link: export "${name}" does not exist (declared NOT EMITTED)` };
  }
  const v = fn(...args);
  return { value: v };
}
function callJs(name, args) {
  const fn = jsJudge[name];
  if (typeof fn !== "function") {
    return { trap: `link: export "${name}" does not exist in the JS judge` };
  }
  try {
    return { value: fn(...args) };
  } catch (e) {
    return { trap: `RangeError: ${e.message}` };
  }
}

const MATRICES = {
  dev_loop_verdict: {
    // The facts are boolean; each judge receives them in its own type
    // system -- the JS artifact strictly compares `=== false`, so feeding it
    // 1/0 would test the harness, not the judges. A fact is `url ok`, not
    // the number one.
    args: (url_ok, marker_found, diff_ok) => [
      Boolean(url_ok), Boolean(marker_found), Boolean(diff_ok),
    ],
    wasmArgs: (url_ok, marker_found, diff_ok) => [url_ok, marker_found, diff_ok],
    cases: [
      [1, 1, 1], [1, 1, 0], [1, 0, 1], [1, 0, 0],
      [0, 1, 1], [0, 1, 0], [0, 0, 1], [0, 0, 0],
    ],
  },
  diff_within_threshold: {
    args: (measured, threshold) => [measured, threshold],
    wasmArgs: (measured, threshold) => [measured, threshold],
    cases: [
      [0.0, 5.0], [4.9999, 5.0], [5.0, 5.0], [5.000001, 5.0],
      [100.0, 5.0], [-0.5, 5.0], [3.7, 4.0], [4.0, 4.0], [4.1, 4.0],
    ],
  },
  reload_page: { args: () => [], wasmArgs: () => [], cases: [[]] },
};

for (const [name, { args, wasmArgs, cases }] of Object.entries(MATRICES)) {
  if (typeof jsJudge[name] !== "function" && typeof wasm[name] !== "function") continue;
  for (const c of cases) {
    const js = callJs(name, args(...c));
    const was = callWasm(name, wasmArgs(...c));
    const norm = (v) => (typeof v === "boolean" ? (v ? 1 : 0) : v);
    const row = {
      fn: name,
      input: c,
      js: js.value ?? js.trap,
      wasm: was.value ?? was.trap,
      agree: !js.trap && !was.trap && JSON.stringify(norm(js.value)) === JSON.stringify(norm(was.value)),
    };
    report.parity_rows.push(row);
  }
}

// G3 negatives: the announced fns MUST trap at link when called.
for (const name of report.export_delta?.missing_in_wasm ?? []) {
  const was = callWasm(name, []);
  report.link_fail_cases.push({ fn: name, wasm: was.trap ?? "CALLED (BUG: silent)", fail_closed: Boolean(was.trap) });
}

// The partial-judge refusal: count > 0 means the runtime must refuse.
report.partial_judge_refusal = {
  count: notEmittedCount,
  runtime_must_refuse: notEmittedCount > 0,
  policy: "a runtime needing the whole judge refuses when __NOT_EMITTED_COUNT != 0",
};

const disagreements = report.parity_rows.filter((r) => !r.agree);
const failedLinkProofs = report.link_fail_cases.filter((r) => !r.fail_closed);
report.disagreements = disagreements.length;
// The honest statuses: PARITY_FULL means every declared fn lowered and the
// fact matrix agrees; PARITY_PARTIAL_JUDGE means the matrix agrees but the
// module announced omissions -- a runtime needing the whole judge refuses
// it (count != 0). Never a green word over a partial artifact.
report.result =
  disagreements.length !== 0 || failedLinkProofs.length !== 0
    ? "BLOCK"
    : notEmittedCount > 0
      ? "PARITY_PARTIAL_JUDGE"
      : "PARITY_FULL";
console.log(JSON.stringify(report, null, 2));
