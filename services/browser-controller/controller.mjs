// browser-controller: the M2/M3 transport adapter ("t27-plumbing").
//
// Role: carry one navigation and one read over CDP on loopback, nothing more.
// It decides nothing. Every threshold it obeys is imported from the
// generated doors (specs/browser/open-read.gen.ts, specs/browser/click.gen.ts),
// which are emitted by `t27c gen-ts` from the .t27 specs. If a number appears
// here that a spec also owns, that is a bug: fix the spec, not this file.
//
// Loopback guardrail: the CDP endpoint is only ever the ws://127.0.0.1 URL
// Chrome itself prints at launch (--remote-debugging-port=0 binds loopback).
// This file never publishes the port and never speaks to a remote host.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { READ_TIMEOUT_MS } from '../../specs/browser/open-read.gen.ts';
import {
    CLICK_TIMEOUT_MS,
    NAVIGATION_TIMEOUT_MS,
    ALLOWED_PLACE,
} from '../../specs/browser/click.gen.ts';

const DEVTOOLS_LISTEN_RE = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+)/;

function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label}: exceeded ${ms} ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

class Cdp {
    constructor(wsUrl) {
        this.wsUrl = wsUrl;
        this.nextId = 1;
        this.pending = new Map();
        this.handlers = new Map();
    }

    connect() {
        return new Promise((resolve, reject) => {
            this.ws = new WebSocket(this.wsUrl);
            this.ws.onopen = () => resolve();
            this.ws.onerror = () => reject(new Error(`CDP websocket failed: ${this.wsUrl}`));
            this.ws.onclose = () => {
                for (const { reject: rej } of this.pending.values()) {
                    rej(new Error('CDP websocket closed'));
                }
                this.pending.clear();
            };
            this.ws.onmessage = (event) => {
                const msg = JSON.parse(event.data);
                if (msg.id !== undefined && this.pending.has(msg.id)) {
                    const { resolve: res, reject: rej } = this.pending.get(msg.id);
                    this.pending.delete(msg.id);
                    if (msg.error) rej(new Error(`CDP ${msg.error.message || JSON.stringify(msg.error)}`));
                    else res(msg.result);
                } else if (msg.method && this.handlers.has(msg.method)) {
                    for (const handler of this.handlers.get(msg.method)) handler(msg);
                }
            };
        });
    }

    send(method, params = {}, sessionId) {
        const id = this.nextId++;
        const payload = { id, method, params };
        if (sessionId) payload.sessionId = sessionId;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify(payload));
        });
    }

    on(method, handler) {
        if (!this.handlers.has(method)) this.handlers.set(method, []);
        this.handlers.get(method).push(handler);
    }

    close() {
        try { this.ws.close(); } catch { /* already closed */ }
    }
}

export async function launchBrowser({ chromeBin, userDataDir, log = () => {} }) {
    // Plumbing: pick the headless flag from the binary name. The Playwright
    // headless-shell binary is always headless; the full .app binary needs
    // the new headless mode.
    const headlessFlag = path.basename(chromeBin).includes('headless') ? '--headless' : '--headless=new';
    const args = [
        headlessFlag,
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-crash-reporter',
        '--remote-allow-origins=http://127.0.0.1',
        'about:blank',
    ];
    const child = spawn(chromeBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const wsUrl = await withTimeout(new Promise((resolve, reject) => {
        let stderrText = '';
        child.stderr.on('data', (chunk) => {
            stderrText += chunk;
            const match = DEVTOOLS_LISTEN_RE.exec(stderrText);
            if (match) resolve(match[1]);
        });
        child.on('exit', (code) => reject(new Error(`browser exited early (code ${code}); stderr: ${stderrText.trim()}`)));
    }), 10_000, 'waiting for DevTools endpoint');
    log({ event: 'browser_launched', cdp: wsUrl });
    return { child, wsUrl };
}

export async function runOpenRead({ chromeBin, userDataDir, url, log = () => {}, screenshot = false, viewport = null, settleMs = 0 }) {
    const { child, wsUrl } = await launchBrowser({ chromeBin, userDataDir, log });
    const cdp = new Cdp(wsUrl);
    const outcome = {};
    try {
        await cdp.connect();

        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        log({ event: 'session_attached', targetId });

        await cdp.send('Page.enable', {}, sessionId);
        if (viewport) {
            // Plumbing only: shape the capture surface to the caller's size.
            await cdp.send('Emulation.setDeviceMetricsOverride', {
                width: viewport.width,
                height: viewport.height,
                deviceScaleFactor: 0,
                mobile: false,
            }, sessionId);
            log({ event: 'viewport_set', ...viewport });
        }

        cdp.on('Page.loadEventFired', (msg) => {
            if (msg.sessionId === sessionId) cdp.loadResolve?.();
        });

        const navStart = performance.now();
        // The spec's navigation bound starts here: send -> load event.
        const loaded = new Promise((resolve) => { cdp.loadResolve = resolve; });
        const guarded = withTimeout(loaded, READ_TIMEOUT_MS, 'page load');
        const nav = await cdp.send('Page.navigate', { url }, sessionId);
        log({ event: 'navigated', url, frameId: nav.frameId });
        await guarded;
        outcome.navigateMs = Math.round(performance.now() - navStart);

        const readStart = performance.now();
        const evaluated = await cdp.send('Runtime.evaluate', {
            expression: 'JSON.stringify({ title: document.title, text: document.body.innerText })',
            returnByValue: true,
        }, sessionId);
        const payload = JSON.parse(evaluated.result.value);
        outcome.readMs = Math.round(performance.now() - readStart);
        outcome.title = payload.title;
        outcome.text = payload.text;
        log({ event: 'read', title: payload.title, bytes: Buffer.byteLength(payload.text, 'utf8') });
        if (settleMs > 0) {
            // Plumbing only: give in-flight subresources (images, fonts) a
            // fixed grace window before proof pixels are captured.
            await new Promise((r) => setTimeout(r, settleMs));
            log({ event: 'settled', ms: settleMs });
        }
          if (screenshot) {
              // Transport-level capture: the caller asked for proof pixels.
              const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
              outcome.screenshotBase64 = shot.data;
              log({ event: 'screenshot', bytes: Buffer.byteLength(outcome.screenshotBase64, 'base64') });
          }
          return outcome;
    } finally {
        cdp.close();
        await cdp.send('Browser.close').catch(() => {});
        child.kill('SIGTERM');
        // Wait for the browser to release its profile directory before the
        // caller removes it, with a hard stop if it ignores SIGTERM.
        await new Promise((resolve) => {
            const exited = () => resolve();
            child.once('exit', exited);
            setTimeout(() => {
                child.kill('SIGKILL');
                child.once('exit', exited);
            }, 3000).unref?.();
        });
    }
}

// Guard-by-place, transport-shaped: the ONLY thing this adapter can ever
// click is the element resolved by the door's ALLOWED_PLACE selector on the
// page it was told to navigate to. It takes no selector from its caller,
// never clicks coordinates and never clicks a second element. If the
// declared place resolves to nothing, no click happens at all
// (elementFound: false) -- the task fails closed.
export async function runPlaceClick({ chromeBin, userDataDir, url, log = () => {}, screenshot = false, settleMs = 0 }) {
    const { child, wsUrl } = await launchBrowser({ chromeBin, userDataDir, log });
    const cdp = new Cdp(wsUrl);
    const outcome = { place: ALLOWED_PLACE, elementFound: false, clicked: false };
    try {
        await cdp.connect();

        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        log({ event: 'session_attached', targetId });

        await cdp.send('Page.enable', {}, sessionId);
        cdp.on('Page.loadEventFired', (msg) => {
            if (msg.sessionId === sessionId) cdp.loadResolve?.();
        });

        const navStart = performance.now();
        const loaded = new Promise((resolve) => { cdp.loadResolve = resolve; });
        const navGuarded = withTimeout(loaded, NAVIGATION_TIMEOUT_MS, 'page load');
        await cdp.send('Page.navigate', { url }, sessionId);
        log({ event: 'navigated', url });
        await navGuarded;
        outcome.navigateMs = Math.round(performance.now() - navStart);

        // Guard step 1: resolve the declared place, and only it.
        const probe = await cdp.send('Runtime.evaluate', {
            expression: `(() => { const el = document.querySelector(${JSON.stringify(ALLOWED_PLACE)}); return el ? 'found' : 'missing'; })()`,
            returnByValue: true,
        }, sessionId);
        outcome.elementFound = probe.result.value === 'found';
        log({ event: 'place_probe', place: ALLOWED_PLACE, elementFound: outcome.elementFound });
        if (!outcome.elementFound) return outcome;

        // Guard step 2: click exactly the resolved element, once.
        const clickStart = performance.now();
        const clicked = await withTimeout(cdp.send('Runtime.evaluate', {
            expression: `(() => { const el = document.querySelector(${JSON.stringify(ALLOWED_PLACE)}); if (!el) return 'missing'; el.click(); return 'clicked'; })()`,
            returnByValue: true,
        }, sessionId), CLICK_TIMEOUT_MS, 'click');
        outcome.clicked = clicked.result.value === 'clicked';
        outcome.clickMs = Math.round(performance.now() - clickStart);
        log({ event: 'clicked', place: ALLOWED_PLACE, clicked: outcome.clicked });

        // Read the page back so the caller can verify the post-condition
        // (the fixture sets its marker text as an effect of the click).
        const readStart = performance.now();
        const evaluated = await cdp.send('Runtime.evaluate', {
            expression: 'JSON.stringify({ title: document.title, text: document.body.innerText })',
            returnByValue: true,
        }, sessionId);
        const payload = JSON.parse(evaluated.result.value);
        outcome.readMs = Math.round(performance.now() - readStart);
        outcome.title = payload.title;
        outcome.text = payload.text;
        log({ event: 'read', title: payload.title, bytes: Buffer.byteLength(payload.text, 'utf8') });
        if (settleMs > 0) {
            // Plumbing only: give in-flight subresources (images, fonts) a
            // fixed grace window before proof pixels are captured.
            await new Promise((r) => setTimeout(r, settleMs));
            log({ event: 'settled', ms: settleMs });
        }
          if (screenshot) {
              // Transport-level capture: the caller asked for proof pixels.
              const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
              outcome.screenshotBase64 = shot.data;
              log({ event: 'screenshot', bytes: Buffer.byteLength(outcome.screenshotBase64, 'base64') });
          }
          return outcome;
    } finally {
    cdp.close();
    await cdp.send('Browser.close').catch(() => {});
    child.kill('SIGTERM');
    await new Promise((resolve) => {
        const exited = () => resolve();
        child.once('exit', exited);
        setTimeout(() => {
            child.kill('SIGKILL');
            child.once('exit', exited);
        }, 3000).unref?.();
    });
    }
    }

    // runDevLoop: the M3 dev-loop transport (issue T27B_BROWSER_AGENT_M3_DEV_LOOP).
    // Carries the mechanical half of the dev-loop cycle over CDP:
    //   navigate -> read DOM -> screenshot (baseline)
    //     -> await waitForChange()  (the caller flips the served content,
    //        simulating file_change on disk)
    //     -> Page.reload -> read DOM -> screenshot (after change)
    // It decides nothing: every fact it returns (titles, texts, screenshots,
    // timings) is judged by the generated module from dev-loop.t27.
    export async function runDevLoop({ chromeBin, userDataDir, url, log = () => {}, waitForChange = async () => {}, probeSelector = null }) {
    const { child, wsUrl } = await launchBrowser({ chromeBin, userDataDir, log });
    const cdp = new Cdp(wsUrl);
    const outcome = {};
    try {
    await cdp.connect();

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    log({ event: 'session_attached', targetId });

    await cdp.send('Page.enable', {}, sessionId);
    cdp.on('Page.loadEventFired', (msg) => {
        if (msg.sessionId === sessionId) cdp.loadResolve?.();
    });

    const readDom = async (label) => {
        const evaluated = await cdp.send('Runtime.evaluate', {
            expression: 'JSON.stringify({ title: document.title, text: document.body.innerText })',
            returnByValue: true,
        }, sessionId);
        const payload = JSON.parse(evaluated.result.value);
        log({ event: 'read', phase: label, title: payload.title, bytes: Buffer.byteLength(payload.text, 'utf8') });
        return payload;
    };

    const capture = async (label) => {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        log({ event: 'screenshot', phase: label, bytes: Buffer.byteLength(shot.data, 'base64') });
        return shot.data;
    };

    const navStart = performance.now();
    const loaded = new Promise((resolve) => { cdp.loadResolve = resolve; });
    await cdp.send('Page.navigate', { url }, sessionId);
    log({ event: 'navigated', url });
    await withTimeout(loaded, NAVIGATION_TIMEOUT_MS, 'page load');
    outcome.navigateMs = Math.round(performance.now() - navStart);

    const before = await readDom('baseline');
    outcome.titleBefore = before.title;
    outcome.textBefore = before.text;
    outcome.screenshotBeforeBase64 = await capture('baseline');
    if (waitForChange) {
        await waitForChange();
        log({ event: 'file_change_simulated' });
    }

    const reloadStart = performance.now();
    const reloaded = new Promise((resolve) => { cdp.loadResolve = resolve; });
    await cdp.send('Page.reload', { ignoreCache: true }, sessionId);
    await withTimeout(reloaded, NAVIGATION_TIMEOUT_MS, 'page reload');
    outcome.reloadMs = Math.round(performance.now() - reloadStart);

    const after = await readDom('after-reload');
    outcome.titleAfter = after.title;
    outcome.textAfter = after.text;
    if (probeSelector) {
        const probe = await cdp.send('Runtime.evaluate', {
            expression: `(() => { const el = document.querySelector(${JSON.stringify(probeSelector)}); return el ? el.textContent : ''; })()`,
            returnByValue: true,
        }, sessionId);
        outcome.markerFragmentAfter = probe.result.value ?? '';
        log({ event: 'probe', selector: probeSelector, fragment: outcome.markerFragmentAfter });
    }
    outcome.screenshotAfterBase64 = await capture('after-reload');
    return outcome;
    } finally {
    cdp.close();
    await cdp.send('Browser.close').catch(() => {});
    child.kill('SIGTERM');
    await new Promise((resolve) => {
        const exited = () => resolve();
        child.once('exit', exited);
        setTimeout(() => {
            child.kill('SIGKILL');
            child.once('exit', exited);
        }, 3000).unref?.();
    });
    }
    }
