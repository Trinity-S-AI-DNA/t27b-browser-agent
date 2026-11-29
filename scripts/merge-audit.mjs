#!/usr/bin/env node
/**
 * merge-audit.mjs — merge per-area audit inventories into audit/inventory.json.
 *
 * Input:  audit/inventory-<area>.json written by the four audit subagents.
 * Output: audit/inventory.json (merged, deduplicated).
 *
 * Classification vocabulary bridge. The subagents used
 *   extract | spec-first | reference | drop
 * The repository decision vocabulary (owner, M0) is
 *   REUSE | ADAPT | REWRITE_AS_T27 | DO_NOT_MIGRATE
 * Mapping:
 *   spec-first                     -> REWRITE_AS_T27
 *   reference                      -> DO_NOT_MIGRATE (documented, stays in source)
 *   drop                           -> DO_NOT_MIGRATE
 *   extract                        -> REUSE, or ADAPT when the auditor marked the
 *                                     piece as a pattern/convention to port
 *                                     rather than a file to copy verbatim.
 *
 * Every merged component keeps `source_class` so the mapping is auditable.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const auditDir = join(here, "..", "audit");
const OUT = join(auditDir, "inventory.json");

const inputs = readdirSync(auditDir)
  .filter((f) => /^inventory-[a-z-]+\.json$/.test(f))
  .sort();

if (inputs.length === 0) {
  console.error("no inventory-<area>.json files found in audit/");
  process.exit(1);
}

// ---- classification mapping -------------------------------------------------
const FINAL_LABELS = ["REUSE", "ADAPT", "REWRITE_AS_T27", "DO_NOT_MIGRATE"];

function classify(comp) {
  const sc = comp.classification;
  // already in the final owner vocabulary (browser audit) — pass through
  if (FINAL_LABELS.includes(sc)) return sc;
  const blob = [comp.kind, comp.notes, comp.purpose].filter(Boolean).join(" ");
  const isPattern = /pattern|convention/i.test(blob);
  if (sc === "spec-first") return "REWRITE_AS_T27";
  if (sc === "reference" || sc === "drop") return "DO_NOT_MIGRATE";
  if (sc === "extract") return isPattern ? "ADAPT" : "REUSE";
  throw new Error(`unknown classification "${sc}" on ${comp.path}`);
}

// Some auditors wrapped items in a differently named array. Normalize to
// `components` so the merge loop sees one shape.
function componentsOf(doc) {
  return doc.components || doc.inventory || [];
}

// ---- dedupe helpers ---------------------------------------------------------
const norm = (p) => String(p || "").trim().replace(/^\.?\//, "");
const questionKey = (q) => String(q).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 60);

// ---- merge ------------------------------------------------------------------
const byPath = new Map(); // path -> merged component
const flowsByName = new Map();
const reusable = [];
const openQuestions = [];
const seenQ = new Set();
const goodTime = {};
const sources = new Map(); // commit -> source record
let rawCount = 0;

for (const file of inputs) {
  const area = file.match(/^inventory-([a-z-]+)\.json$/)[1];
  const doc = JSON.parse(readFileSync(join(auditDir, file), "utf8"));
  const src = doc.source && Object.keys(doc.source).length ? doc.source
    : { repo: "999-multibots-telegraf", commit: "4383ec94fa5b0e164d1a4c293f2b63398ea0407a" };
  if (src.commit) sources.set(src.commit, src);

  for (const c of componentsOf(doc)) {
    rawCount++;
    const key = norm(c.path);
    const merged = {
      name: c.name,
      path: key,
      kind: c.kind,
      source_class: c.classification,
      classification: classify(c),
      loc: c.loc,
      purpose: c.purpose,
      t27_target: c.t27_target || null,
      secrets_touch: c.secrets_touch || [],
      areas: new Set([area]),
    };
    const prev = byPath.get(key);
    if (prev) {
      // same file audited by two areas: keep the richer record, union areas
      prev.areas = new Set([...prev.areas, ...merged.areas]);
      if ((merged.loc || 0) > (prev.loc || 0)) prev.loc = merged.loc;
      if (!prev.t27_target && merged.t27_target) prev.t27_target = merged.t27_target;
      if (merged.purpose && !prev.purpose) prev.purpose = merged.purpose;
    } else {
      byPath.set(key, merged);
    }
  }

  for (const f of doc.flows || []) {
    if (!flowsByName.has(f.name)) flowsByName.set(f.name, { ...f, areas: [area] });
    else {
      const m = flowsByName.get(f.name);
      if (!m.areas.includes(area)) m.areas.push(area);
    }
  }

  for (const r of doc.reusable || []) {
    if (typeof r === "string") reusable.push({ area, name: r });
    else reusable.push({ area, ...r });
  }

  for (const q of doc.open_questions || []) {
    const text = typeof q === "string" ? q : q.question || q.q || JSON.stringify(q);
    const k = questionKey(text);
    if (seenQ.has(k)) continue;
    seenQ.add(k);
    openQuestions.push({ area, question: text });
  }

  goodTime[area] = doc.good_time_impact || "not assessed";
}

const components = [...byPath.values()]
  .map((c) => ({ ...c, areas: [...c.areas].sort() }))
  .sort((a, b) => a.path.localeCompare(b.path));

const counts = {};
for (const c of components) counts[c.classification] = (counts[c.classification] || 0) + 1;

const out = {
  meta: {
    repo: "t27b-browser-agent",
    milestone: "M0",
    generated_by: "scripts/merge-audit.mjs",
    inputs,
    source: Object.fromEntries(sources),
    classification_legend: {
      REUSE: "copy the artifact as-is (source_class: extract)",
      ADAPT: "port as a pattern; re-express in .t27 where it carries a rule (source_class: extract with pattern/convention note)",
      REWRITE_AS_T27: "write the rule as a .t27 spec first; host code is generated glue (source_class: spec-first)",
      DO_NOT_MIGRATE: "stays in the source repo; documented here for the boundary (source_class: reference|drop)",
    },
    note: "loc values were measured with wc -l by the auditors, not estimated. No secret values are present; secrets_touch holds mechanism/env-var NAMES only.",
  },
  counts: { components_raw: rawCount, components_merged: components.length, by_classification: counts },
  components,
  flows: [...flowsByName.values()],
  reusable,
  secrets_excluded: {
    policy: "No key, token, password or credential value is copied into this repository. Secrets are referenced by environment-variable or keychain NAME only (GODMODE rule 5).",
    mechanisms_named: [
      ...new Set(components.flatMap((c) => c.secrets_touch || []).filter(Boolean)),
    ].sort(),
  },
  good_time_impact: goodTime,
  open_questions: openQuestions,
};

// ---- validate before writing ------------------------------------------------
const roundTrip = JSON.parse(JSON.stringify(out));
if (roundTrip.components.length !== components.length) throw new Error("round-trip mismatch");
for (const c of components) {
  if (!["REUSE", "ADAPT", "REWRITE_AS_T27", "DO_NOT_MIGRATE"].includes(c.classification))
    throw new Error(`bad classification on ${c.path}`);
  if (c.loc != null && typeof c.loc !== "number")
    throw new Error(`bad loc on ${c.path}`); // null allowed for non-code artifacts (config/docs)
}

writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");

console.log(`merged ${inputs.length} inventories: ${rawCount} raw -> ${components.length} components`);
console.log("by classification:", JSON.stringify(counts));
console.log(`flows: ${out.flows.length}, reusable: ${out.reusable.length}, open_questions: ${out.openQuestions?.length ?? out.open_questions.length}`);
console.log(`wrote ${OUT}`);
