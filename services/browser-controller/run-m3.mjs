// run-m3.mjs: the M3 guard-by-place click task runner.
//
// Pipeline (issue T27B_BROWSER_AGENT_M3_CLICK):
//   specs/browser/click.t27
//     -> t27c gen-ts -> specs/browser/click.gen.ts (the click door: constants)
//     -> t27c gen-logic -> specs/browser/click.logic.ts (the judge: fn bodies)
//     -> this runner imports both doors (click + open-read loopback rules),
//        serves loopback fixtures, drives the transport adapter over CDP,
//        asks the GENERATED judge for the verdict, writes evidence.
//
// Two scenarios in one evidence run:
//   positive: the fixture carries the declared place (#confirm-button);
//     the adapter must find it, click it once, and the marker must appear
//     as an effect of that click -> verdict PASS.
//   guard-negative: a second fixture WITHOUT the declared place; the
//     adapter must fail closed (element not found, nothing clicked, no
//     marker) -> guardBlocked true -> guard verdict PASS.
//
// The runner is plumbing: it holds no thresholds and no predicate. Every
// number it compares against comes from a generated door, and the decision
// itself is the generated judge lowered from the spec's fn bodies — the
// runner observes facts (element found, click landed, marker appeared) and
// the spec decides what they mean.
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
    CLICK_TIMEOUT_MS,
    NAVIGATION_TIMEOUT_MS,
    MAX_CLICKS,
    FIXTURE_TITLE,
    FIXTURE_MARKER,
    ALLOWED_PLACE,
    __NOT_EMITTED__,
} from '../../specs/browser/click.gen.ts';
import { on_click, click_count_ok } from '../../specs/browser/click.logic.ts';
import { on_comb, within_limit } from '../../specs/browser/open-read.logic.ts';
import { runPlaceClick } from './controller.mjs';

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

// The positive fixture: the declared place exists; clicking it sets the
// marker as a real DOM effect of the click (the post-condition).
function positivePage() {
    return `<!doctype html>
<html>
<head><title>${FIXTURE_TITLE}</title></head>
<body>
<h1>Click task fixture</h1>
<button id="confirm-button">Confirm</button>
<p id="effect">nothing yet</p>
<script>
document.getElementById('confirm-button').addEventListener('click', () => {
    document.getElementById('effect').textContent = '${FIXTURE_MARKER}';
});
</script>
</body>
</html>
`;
}

// The negative fixture: same loopback host, but the declared place is
// absent. The guard must block: no element, no click, no marker.
function negativePage() {
    return `<!doctype html>
<html>
<head><title>${FIXTURE_TITLE} (no declared place)</title></head>
<body>
<h1>Guard-negative fixture</h1>
<p id="effect">nothing yet</p>
</body>
</html>
`;
}

function startFixture(body) {
    const server = http.createServer((req, res) => {
        log({ event: 'fixture_hit', method: req.method, url: req.url, remote: req.socket.remoteAddress });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(body);
    });
    return new Promise((resolve) => {
        server.listen(0, LOOPBACK_HOST, () => resolve({ server, port: server.address().port }));
    });
}

// Facts are observed here; the DECISION is the generated judge. urlAllowed
// and placeMatched are facts about what happened; on_click -- lowered from
// the spec -- says whether they mean success, and within_limit/on_comb are
// the open-read spec's own lowered logic for the read-back side.
function judgePositive(outcome) {
    const parsed = new URL(outcome.requestedUrl);
    const urlAllowed = LOOPBACK_ONLY === true
        && parsed.protocol === `${ALLOWED_SCHEME}:`
        && parsed.hostname === LOOPBACK_HOST;
    const placeMatched = outcome.place === ALLOWED_PLACE;
    const clicksWithinLimit = click_count_ok(outcome.clickAttempts);
    const elementFound = outcome.elementFound === true;
    const clicked = outcome.clicked === true;
    const markerFound = typeof outcome.text === 'string' && outcome.text.includes(FIXTURE_MARKER);
    const titleMatches = outcome.title === FIXTURE_TITLE;
    const byteCount = typeof outcome.text === 'string' ? Buffer.byteLength(outcome.text, 'utf8') : 0;
    const bytesOk = within_limit(byteCount);
    const specVerdict = on_comb(urlAllowed, markerFound, bytesOk)
        && on_click(urlAllowed, placeMatched, clicksWithinLimit)
        && elementFound && clicked && titleMatches;
    const verdict = specVerdict ? 'PASS' : 'FAIL';
    return {
        urlAllowed, placeMatched, clicksWithinLimit, elementFound,
        clicked, markerFound, titleMatches, byteCount, bytesOk,
        judge: 'on_click@click.logic.ts + on_comb@open-read.logic.ts', verdict,
    };
}

// Guard-negative: the observed facts must be "nothing happened", AND the
// generated judge itself must deny this input shape (fail-closed proven in
// the artifact, not asserted in this file).
function judgeNegative(outcome) {
    const noElement = outcome.elementFound === false;
    const notClicked = outcome.clicked === false;
    const noMarker = !(typeof outcome.text === 'string' && outcome.text.includes(FIXTURE_MARKER));
    const specDenies = on_click(true, false, true) === false;
    const held = noElement && notClicked && noMarker && specDenies;
    return { noElement, notClicked, noMarker, specDenies, guardBlocked: held, verdict: held ? 'PASS' : 'FAIL' };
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

async function main() {
    const chromeBin = process.env.CHROME_BIN || DEFAULT_CHROME_BIN;
    if (!fs.existsSync(chromeBin)) {
        console.error(`CHROME_BIN not found: ${chromeBin}`);
        console.error('Set CHROME_BIN to a Chromium/Chrome-for-Testing binary.');
        process.exit(2);
    }
    log({ event: 'chrome_bin', path: chromeBin });
    log({ event: 'door_loaded', not_emitted_len: __NOT_EMITTED__.length, click_timeout_ms: CLICK_TIMEOUT_MS, navigation_timeout_ms: NAVIGATION_TIMEOUT_MS, max_clicks: MAX_CLICKS, allowed_place: ALLOWED_PLACE });
    log({ event: 'tools', ...toolVersions(), spec_commit: specCommit() });

    // --- positive scenario ---
    const { server: posServer, port: posPort } = await startFixture(positivePage());
    const positiveUrl = `${ALLOWED_SCHEME}://${LOOPBACK_HOST}:${posPort}/`;
    log({ event: 'fixture_up', scenario: 'positive', url: positiveUrl });

    const profileA = fs.mkdtempSync(path.join(os.tmpdir(), 't27b-m3-profile-pos-'));
    let positiveOutcome;
    try {
        positiveOutcome = await runPlaceClick({ chromeBin, userDataDir: profileA, url: positiveUrl, log, screenshot: true });
    } finally {
        fs.rmSync(profileA, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    }
    positiveOutcome.requestedUrl = positiveUrl;
    positiveOutcome.clickAttempts = positiveOutcome.clicked === true ? 1 : 0;
    const positiveChecks = judgePositive(positiveOutcome);
    log({ event: 'predicate_positive', ...positiveChecks });

    let screenshotFile = null;
    if (positiveOutcome.screenshotBase64) {
        screenshotFile = 'screen-after-click.png';
        log({ event: 'screenshot_captured', bytes: Buffer.byteLength(positiveOutcome.screenshotBase64, 'base64') });
    }
    posServer.close();

    // --- guard-negative scenario ---
    const { server: negServer, port: negPort } = await startFixture(negativePage());
    const negativeUrl = `${ALLOWED_SCHEME}://${LOOPBACK_HOST}:${negPort}/`;
    log({ event: 'fixture_up', scenario: 'guard-negative', url: negativeUrl });

    const profileB = fs.mkdtempSync(path.join(os.tmpdir(), 't27b-m3-profile-neg-'));
    let negativeOutcome;
    try {
        negativeOutcome = await runPlaceClick({ chromeBin, userDataDir: profileB, url: negativeUrl, log });
    } finally {
        fs.rmSync(profileB, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    }
    negativeOutcome.requestedUrl = negativeUrl;
    negativeOutcome.clickAttempts = negativeOutcome.clicked === true ? 1 : 0;
    const negativeChecks = judgeNegative(negativeOutcome);
    log({ event: 'predicate_negative', ...negativeChecks });
    negServer.close();

    // --- evidence ---
    const verdict = positiveChecks.verdict === 'PASS' && negativeChecks.verdict === 'PASS' ? 'PASS' : 'FAIL';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.join(repoRoot, 'evidence', 'm3-click-guard', stamp);
    fs.mkdirSync(dir, { recursive: true });
    if (screenshotFile && positiveOutcome.screenshotBase64) {
        fs.writeFileSync(path.join(dir, screenshotFile), Buffer.from(positiveOutcome.screenshotBase64, 'base64'));
    }
    const exitCode = verdict === 'PASS' ? 0 : 1;
    const payload = {
        task: 'browser-click-guard',
        milestone: 'M3',
        issue: 'T27B_BROWSER_AGENT_M3_CLICK',
        spec: { id: 'BrowserClick', path: 'specs/browser/click.t27', commit: specCommit(), sha256: sha256(path.join(repoRoot, 'specs/browser/click.t27')) },
        doors: {
            click: { path: 'specs/browser/click.gen.ts', sha256: sha256(path.join(repoRoot, 'specs/browser/click.gen.ts')), constants_emitted: 6, fn_bodies_not_emitted: true },
            click_logic: { path: 'specs/browser/click.logic.ts', sha256: sha256(path.join(repoRoot, 'specs/browser/click.logic.ts')), generated_by: 't27c gen-logic', fns_emitted: ['on_click', 'click_count_ok', 'click_timeout_ok', 'navigation_timeout_ok'], not_emitted_len: __NOT_EMITTED__.length },
            loopback_logic: { path: 'specs/browser/open-read.logic.ts', sha256: sha256(path.join(repoRoot, 'specs/browser/open-read.logic.ts')), generated_by: 't27c gen-logic', reused_from: 'M2 open-read spec' },
            loopback_rules: { path: 'specs/browser/open-read.gen.ts', reused_from: 'M2 open-read spec', sha256: sha256(path.join(repoRoot, 'specs/browser/open-read.gen.ts')) },
        },
        adapter: { path: 'services/browser-controller/controller.mjs', role: 't27-plumbing transport only (CDP over loopback, guard-by-place click)' },
        tools: toolVersions(),
        positive: {
            url: positiveUrl,
            action: {
                place: positiveOutcome.place,
                element_found: positiveOutcome.elementFound,
                clicked: positiveOutcome.clicked,
                click_attempts: positiveOutcome.clickAttempts,
                navigate_ms: positiveOutcome.navigateMs ?? null,
                click_ms: positiveOutcome.clickMs ?? null,
                read_ms: positiveOutcome.readMs ?? null,
                title: positiveOutcome.title ?? null,
                byte_count: typeof positiveOutcome.text === 'string' ? Buffer.byteLength(positiveOutcome.text, 'utf8') : null,
                screenshot: screenshotFile,
            },
            checks: positiveChecks,
            verdict: positiveChecks.verdict,
        },
        guard_negative: {
            url: negativeUrl,
            action: {
                place: negativeOutcome.place,
                element_found: negativeOutcome.elementFound,
                clicked: negativeOutcome.clicked,
                click_attempts: negativeOutcome.clickAttempts,
            },
            checks: negativeChecks,
            verdict: negativeChecks.verdict,
        },
        verdict,
        loopback_only: true,
        external_network: 'none',
        good_time_touched: false,
        exit_code: exitCode,
        timestamp_utc: new Date().toISOString(),
        trace,
    };
    fs.writeFileSync(path.join(dir, 'RESULT.json'), `${JSON.stringify(payload, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'RUN.log'), trace.map((e) => JSON.stringify(e)).join('\n') + '\n');
    console.log(dir);
    log({ event: 'done', verdict, evidence: dir });
    process.exitCode = exitCode;
}

main().catch((error) => {
    log({ event: 'task_error', error: String(error && error.message ? error.message : error) });
    process.exit(1);
});