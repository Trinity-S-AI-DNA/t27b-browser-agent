// run-m3-devloop.mjs: the M3 dev-loop runner (issue T27B_BROWSER_AGENT_M3_DEV_LOOP).
//
// The dev-loop cycle, carried end-to-end on loopback:
//   file_change (simulated on the fixture server)
//     -> Page.reload over CDP
//     -> probe (DOM read-back)
//     -> screenshot (baseline + after-change)
//     -> diff (measured fact: PNG byte-diff percent)
//     -> verdict (the GENERATED judge from specs/browser/dev-loop.t27)
//
// The runner is plumbing: it observes facts (titles, texts, marker element
// read-back, byte-diff percent, timings) and the spec decides what they
// mean. Every decision in the live path -- url_allowed, marker_present,
// diff_within_threshold, dev_loop_verdict -- is a fn lowered by
// `t27c gen-logic` from the spec; no predicate lives in this file.
//
// Three scenarios in one evidence run:
//   positive (invisible change): the file changed (title rev bumped) but
//     the visible page kept the declared marker and the pixels did not
//     move beyond the threshold -> dev_loop_verdict true -> PASS.
//   guard-negative (marker regression): the file change dropped the
//     declared marker -> dev_loop_verdict false -> the loop correctly
//     flags the regression -> guard verdict PASS.
//   visual-regression: the marker survived but the pixels moved far
//     beyond the threshold -> dev_loop_verdict false -> flagged -> PASS.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
    ALLOWED_SCHEME,
    LOOPBACK_HOST,
    LOOPBACK_ONLY,
} from '../../specs/browser/open-read.gen.ts';
import {
    FIXTURE_TITLE,
    FIXTURE_MARKER,
    DIFF_THRESHOLD_PERCENT,
    WATCH_POLL_INTERVAL_MS,
    MARKER_SELECTOR,
    __NOT_EMITTED__,
} from '../../specs/browser/dev-loop.gen.ts';
import {
    url_allowed,
    marker_present,
    diff_within_threshold,
    dev_loop_verdict,
} from '../../specs/browser/dev-loop.logic.ts';
import { runDevLoop } from './controller.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const DEFAULT_CHROME_BIN = path.join(
    os.homedir(),
    'Library',
    'Caches',
    'ms-playwright',
    'chromium-1255',
    'chrome-mac-arm64',
    'Google Chrome for Testing.app',
    'Contents',
    'MacOS',
    'Google Chrome for Testing',
);

const trace = [];
function log(entry) {
    const stamped = { at: new Date().toISOString(), ...entry };
    trace.push(stamped);
    console.error(JSON.stringify(stamped));
}

function sha256(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// --- fixtures -------------------------------------------------------------
// v1: the baseline page. v2 family: what the file "changed into".
function page({ title, withMarker, banner, rev }) {
    return `<!doctype html>
${rev ? `<!-- fixture rev ${rev}: invisible change, pixels must not move -->` : ''}
<html>
<head><title>${title}</title></head>
<body>
<h1>Dev-loop fixture</h1>
${withMarker ? `<p id="marker">${FIXTURE_MARKER}</p>` : '<p id="marker">MARKER-DROPPED</p>'}
${banner ? '<div id="banner" style="background:#c0392b;color:#fff;font-size:96px;padding:120px;text-align:center">VISUAL REGRESSION BANNER</div>' : ''}
</body>
</html>
`;
}

// A fixture server whose body the runner flips in place -- the mechanical
// stand-in for a file change on disk.
function startMutableFixture(initialBody) {
    let body = initialBody;
    const server = http.createServer((req, res) => {
        log({ event: 'fixture_hit', method: req.method, url: req.url, remote: req.socket.remoteAddress });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(body);
    });
    return {
        server,
        flip(newBody) { body = newBody; },
        listen: () => new Promise((resolve) => {
            server.listen(0, LOOPBACK_HOST, () => resolve(server.address().port));
        }),
        close: () => new Promise((resolve) => server.close(resolve)),
    };
}

// Measured fact: percent of PNG bytes that differ between two screenshots.
// This is a measurement, not a decision -- diff_within_threshold() from the
// generated judge says whether the measurement is inside the spec's bound.
function pngDiffPercent(base64A, base64B) {
    const a = Buffer.from(base64A, 'base64');
    const b = Buffer.from(base64B, 'base64');
    if (a.length !== b.length) return 100.0;
    let differing = 0;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) differing += 1;
    }
    return (differing / a.length) * 100;
}

// Facts -> generated judge. Same pattern as run-m3.mjs judgePositive: the
// observed facts enter, the lowered fn decides, this file only reports.
function judge({ url, outcome, measuredDiffPercent }) {
    const parsed = new URL(url);
    const urlOk = url_allowed(parsed.hostname, outcome.titleAfter ?? '');
    const loopbackFact = LOOPBACK_ONLY === true
        && parsed.protocol === `${ALLOWED_SCHEME}:`
        && parsed.hostname === LOOPBACK_HOST;
    // DOM fact: the marker element's read-back text (empty if absent).
    const markerFragment = outcome.markerFragmentAfter ?? '';
    const markerFound = marker_present(FIXTURE_MARKER, markerFragment);
    const diffOk = diff_within_threshold(measuredDiffPercent, DIFF_THRESHOLD_PERCENT);
    const verdict = dev_loop_verdict(urlOk && loopbackFact, markerFound, diffOk);
    return {
        urlOk, loopbackFact, markerFound, diffOk,
        measuredDiffPercent,
        threshold: DIFF_THRESHOLD_PERCENT,
        judge: 'dev_loop_verdict@dev-loop.logic.ts',
        verdict: verdict ? 'PASS' : 'FAIL',
    };
}

function toolVersions() {
    const out = {};
    try {
        out.t27c = execFileSync('/Users/playra/.cargo/bin/t27c', ['--version'], { encoding: 'utf8' }).trim();
    } catch { out.t27c = 'unavailable'; }
    out.node = process.version;
    return out;
}

function specCommit() {
    const head = fs.readFileSync(path.join(repoRoot, '.git', 'HEAD'), 'utf8').trim();
    if (head.startsWith('ref:')) {
        const ref = head.slice(5);
        return fs.readFileSync(path.join(repoRoot, '.git', ref), 'utf8').trim();
    }
    return head;
}

// One full dev-loop cycle against one mutable fixture.
async function cycle({ chromeBin, label, v1, v2, expect }) {
    const fixture = startMutableFixture(page(v1));
    const port = await fixture.listen();
    const url = `${ALLOWED_SCHEME}://${LOOPBACK_HOST}:${port}/`;
    log({ event: 'fixture_up', scenario: label, url });

    const profile = fs.mkdtempSync(path.join(os.tmpdir(), `t27b-m3-devloop-${label}-`));
    let outcome;
    try {
        outcome = await runDevLoop({
            chromeBin,
            userDataDir: profile,
            url,
            log,
            probeSelector: MARKER_SELECTOR,
            waitForChange: async () => {
                // the "file_change" event: the served content flips on disk
                await new Promise((r) => setTimeout(r, WATCH_POLL_INTERVAL_MS));
                fixture.flip(page(v2));
                log({ event: 'fixture_flipped', scenario: label });
            },
        });
    } finally {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
        await fixture.close();
    }

    const measuredDiffPercent = pngDiffPercent(outcome.screenshotBeforeBase64, outcome.screenshotAfterBase64);
    const checks = judge({ url, outcome, measuredDiffPercent });
    const guardHeld = checks.verdict === (expect.verdict);
    return { label, url, outcome, measuredDiffPercent, checks, expect, guardHeld };
}

async function main() {
    const chromeBin = process.env.CHROME_BIN || DEFAULT_CHROME_BIN;
    if (!fs.existsSync(chromeBin)) {
        console.error(`CHROME_BIN not found: ${chromeBin}`);
        console.error('Set CHROME_BIN to a Chromium/Chrome-for-Testing binary.');
        process.exit(2);
    }
    log({ event: 'chrome_bin', path: chromeBin });
    log({ event: 'door_loaded', not_emitted_len: __NOT_EMITTED__.length, fixture_title: FIXTURE_TITLE, fixture_marker: FIXTURE_MARKER, diff_threshold_percent: DIFF_THRESHOLD_PERCENT, watch_poll_interval_ms: WATCH_POLL_INTERVAL_MS });
    log({ event: 'tools', ...toolVersions(), spec_commit: specCommit() });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.join(repoRoot, 'evidence', 'm3-dev-loop', stamp);
    fs.mkdirSync(dir, { recursive: true });

    const scenarios = [
        { label: 'positive-invisible-change', v1: { title: FIXTURE_TITLE, withMarker: true }, v2: { title: FIXTURE_TITLE, withMarker: true, rev: 2 }, expect: { verdict: 'PASS' } },
        { label: 'guard-negative-marker-dropped', v1: { title: FIXTURE_TITLE, withMarker: true }, v2: { title: FIXTURE_TITLE, withMarker: false }, expect: { verdict: 'FAIL' } },
        { label: 'visual-regression', v1: { title: FIXTURE_TITLE, withMarker: true }, v2: { title: FIXTURE_TITLE, withMarker: true, banner: true }, expect: { verdict: 'FAIL' } },
    ];

    const results = [];
    let shotIndex = 0;
    for (const s of scenarios) {
        const r = await cycle({ chromeBin, ...s });
        // keep the proof pixels
        fs.writeFileSync(path.join(dir, `${r.label}-before.png`), Buffer.from(r.outcome.screenshotBeforeBase64, 'base64'));
        fs.writeFileSync(path.join(dir, `${r.label}-after.png`), Buffer.from(r.outcome.screenshotAfterBase64, 'base64'));
        log({ event: 'predicate', scenario: r.label, ...r.checks, guardHeld: r.guardHeld });
        results.push({
            scenario: r.label,
            url: r.url,
            titleBefore: r.outcome.titleBefore,
            titleAfter: r.outcome.titleAfter,
            navigateMs: r.outcome.navigateMs,
            reloadMs: r.outcome.reloadMs,
            measuredDiffPercent: r.measuredDiffPercent,
            checks: r.checks,
            expect: r.expect,
            guardHeld: r.guardHeld,
            screenshots: [`${r.label}-before.png`, `${r.label}-after.png`],
        });
        shotIndex += 1;
    }

    const allHeld = results.every((r) => r.guardHeld);
    const exitCode = allHeld ? 0 : 1;
    const payload = {
        task: 'browser-dev-loop',
        milestone: 'M3',
        issue: 'T27B_BROWSER_AGENT_M3_DEV_LOOP',
        cycle: 'file_change -> reload -> probe -> screenshot -> diff -> verdict',
        spec: { id: 'DevLoop', path: 'specs/browser/dev-loop.t27', commit: specCommit(), sha256: sha256(path.join(repoRoot, 'specs/browser/dev-loop.t27')) },
        doors: {
            dev_loop: { path: 'specs/browser/dev-loop.gen.ts', sha256: sha256(path.join(repoRoot, 'specs/browser/dev-loop.gen.ts')), generated_by: 't27c gen-ts' },
            dev_loop_logic: { path: 'specs/browser/dev-loop.logic.ts', sha256: sha256(path.join(repoRoot, 'specs/browser/dev-loop.logic.ts')), generated_by: 't27c gen-logic', fns_emitted: ['url_allowed', 'marker_present', 'diff_within_threshold', 'dev_loop_verdict', 'reload_page', 'take_screenshot', 'compute_pixel_diff'], not_emitted_len: __NOT_EMITTED__.length },
            loopback_rules: { path: 'specs/browser/open-read.gen.ts', reused_from: 'M2 open-read spec', sha256: sha256(path.join(repoRoot, 'specs/browser/open-read.gen.ts')) },
        },
        scenarios: results,
        verdict: allHeld ? 'PASS' : 'FAIL',
        exit_code: exitCode,
        finished_at: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(dir, 'RESULT.json'), JSON.stringify(payload, null, 2));
    fs.writeFileSync(path.join(dir, 'RUN.log'), trace.map((e) => JSON.stringify(e)).join('\n') + '\n');
    for (const r of results) {
        for (const f of r.screenshots) {
            payload.doors[`screenshot_${f}`] = { path: `evidence/m3-dev-loop/${stamp}/${f}`, sha256: sha256(path.join(dir, f)) };
        }
    }
    fs.writeFileSync(path.join(dir, 'RESULT.json'), JSON.stringify(payload, null, 2));
    console.log(JSON.stringify({ verdict: payload.verdict, evidence: path.relative(repoRoot, dir), scenarios: results.map((r) => ({ scenario: r.scenario, verdict: r.checks.verdict, guardHeld: r.guardHeld, diff: r.measuredDiffPercent })) }, null, 2));
    process.exit(exitCode);
}

main().catch((err) => {
    console.error(err);
    process.exit(2);
});
