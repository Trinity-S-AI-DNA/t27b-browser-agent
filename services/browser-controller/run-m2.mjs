// run-m2.mjs: the M2 first end-to-end browser task runner.
//
// Pipeline (issue T27B_BROWSER_AGENT_M2_FIRST_ORCHESTRATION):
//   specs/browser/open-read.t27
//     -> t27c gen-ts -> specs/browser/open-read.gen.ts (the door: constants)
//     -> t27c gen-logic -> specs/browser/open-read.logic.ts (the judge: fns)
//     -> this runner imports both, serves a loopback fixture page,
//        drives services/browser-controller/controller.mjs over CDP,
//        asks the GENERATED judge for the verdict, writes evidence.
//
// The runner is plumbing: it holds no thresholds and no predicate. Every
// number comes from the generated door; the decision comes from the
// generated judge lowered from the spec's fn bodies. The runner observes
// facts; the spec decides what they mean.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
    ALLOWED_SCHEME,
    LOOPBACK_HOST,
    LOOPBACK_ONLY,
    MAX_CONTENT_BYTES,
    FIXTURE_TITLE,
    FIXTURE_MARKER,
    __NOT_EMITTED__,
} from '../../specs/browser/open-read.gen.ts';
import { on_comb, within_limit } from '../../specs/browser/open-read.logic.ts';
import { runOpenRead } from './controller.mjs';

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

function fixturePage() {
    return [
        '<!doctype html>',
        '<html>',
        `<head><title>${FIXTURE_TITLE}</title></head>`,
        '<body>',
        `<h1>${FIXTURE_MARKER}</h1>`,
        '<p>Served on loopback only by the M2 first orchestration fixture.</p>',
        '<p>This page exists to prove the spec-driven task opened a real',
        'browser page and read its content back through the generated door.</p>',
        '</body>',
        '</html>',
    ].join('\n');
}

function startFixture() {
    const body = fixturePage();
    const server = http.createServer((req, res) => {
        log({ event: 'fixture_hit', method: req.method, url: req.url, remote: req.socket.remoteAddress });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(body);
    });
    return new Promise((resolve) => {
        server.listen(0, LOOPBACK_HOST, () => resolve({ server, port: server.address().port, body }));
    });
}

async function main() {
    const chromeBin = process.env.CHROME_BIN || DEFAULT_CHROME_BIN;
    if (!fs.existsSync(chromeBin)) {
        console.error(`CHROME_BIN not found: ${chromeBin}`);
        console.error('Set CHROME_BIN to a Chromium/Chrome-for-Testing binary.');
        process.exit(2);
    }
    log({ event: 'chrome_bin', path: chromeBin });
    log({ event: 'door_loaded', not_emitted_len: __NOT_EMITTED__.length, max_content_bytes: MAX_CONTENT_BYTES });

    const { server, port, body } = await startFixture();
    const url = `${ALLOWED_SCHEME}://${LOOPBACK_HOST}:${port}/`;
    log({ event: 'fixture_up', url });

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't27b-m2-profile-'));
    let outcome;
    try {
        outcome = await runOpenRead({ chromeBin, userDataDir, url, log });
    } catch (error) {
        log({ event: 'task_error', error: String(error && error.message ? error.message : error) });
        server.close();
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
        await writeEvidence({ url, error: String(error && error.message ? error.message : error), verdict: 'FAIL' });
        process.exit(1);
    }
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });

    // Facts observed here; the DECISION is the generated judge (on_comb,
    // within_limit -- lowered from the spec's fn bodies).
    const parsed = new URL(url);
    const urlAllowed = LOOPBACK_ONLY === true
        && parsed.protocol === `${ALLOWED_SCHEME}:`
        && parsed.hostname === LOOPBACK_HOST;
    const markerFound = outcome.text.includes(FIXTURE_MARKER);
    const titleMatches = outcome.title === FIXTURE_TITLE;
    const byteCount = Buffer.byteLength(outcome.text, 'utf8');
    const bodyBytes = Buffer.byteLength(body, 'utf8');
    const bytesOk = within_limit(byteCount);
    const specVerdict = on_comb(urlAllowed, markerFound, bytesOk) && titleMatches;
    const verdict = specVerdict ? 'PASS' : 'FAIL';
    log({ event: 'predicate', urlAllowed, markerFound, titleMatches, byteCount, bytesOk, judge: 'on_comb@open-read.logic.ts', verdict });

    await writeEvidence({
        url,
        outcome,
        checks: { urlAllowed, markerFound, titleMatches, byteCount, bodyBytes, bytesOk },
        verdict,
    });
    process.exit(verdict === 'PASS' ? 0 : 1);
}

async function writeEvidence(result) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.join(repoRoot, 'evidence', 'm2-first-orchestration', stamp);
    fs.mkdirSync(dir, { recursive: true });
    let specCommit = null;
    try {
        specCommit = fs
            .readFileSync(path.join(repoRoot, '.git', 'HEAD'), 'utf8')
            .trim();
        if (specCommit.startsWith('ref:')) {
            const ref = specCommit.slice(4).trim();
            specCommit = fs.readFileSync(path.join(repoRoot, '.git', ref), 'utf8').trim();
        }
    } catch { /* no git metadata; recorded as null */ }
    const payload = {
        task: 'browser-open-read',
        milestone: 'M2',
        issue: 'T27B_BROWSER_AGENT_M2_FIRST_ORCHESTRATION',
        spec: {
            id: 'BrowserOpenRead',
            path: 'specs/browser/open-read.t27',
            commit: specCommit,
        },
        door: {
            path: 'specs/browser/open-read.gen.ts',
            generated_by: 't27c gen-ts (t27c 0.5.2)',
            constants_emitted: 7,
            fn_bodies_not_emitted: true,
        },
        logic: {
            path: 'specs/browser/open-read.logic.ts',
            generated_by: 't27c gen-logic',
            fns: ['on_comb', 'within_limit'],
            judge: 'generated module, not hand-written',
        },
        adapter: {
            path: 'services/browser-controller/controller.mjs',
            role: 't27-plumbing transport only (CDP over loopback)',
        },
        action: {
            navigate_url: result.url,
            title: result.outcome ? result.outcome.title : null,
            byte_count: result.checks ? result.checks.byteCount : null,
            navigate_ms: result.outcome ? result.outcome.navigateMs : null,
            read_ms: result.outcome ? result.outcome.readMs : null,
            error: result.error || null,
        },
        checks: result.checks || null,
        verdict: result.verdict,
        loopback_only: true,
        external_network: 'none',
        good_time_touched: false,
        exit_code: result.verdict === 'PASS' ? 0 : 1,
        timestamp_utc: new Date().toISOString(),
        trace,
    };
    const resultPath = path.join(dir, 'RESULT.json');
    fs.writeFileSync(resultPath, `${JSON.stringify(payload, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'RUN.log'), trace.map((e) => JSON.stringify(e)).join('\n') + '\n');
    console.log(resultPath);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
