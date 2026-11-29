// browser-controller: the M2 transport adapter ("t27-plumbing").
//
// Role: carry one navigation and one read over CDP on loopback, nothing more.
// It decides nothing. Every threshold it obeys is imported from the
// generated door (specs/browser/open-read.gen.ts), which is emitted by
// `t27c gen-ts` from specs/browser/open-read.t27. If a number appears here
// that the spec also owns, that is a bug: fix the spec, not this file.
//
// Loopback guardrail: the CDP endpoint is only ever the ws://127.0.0.1 URL
// Chrome itself prints at launch (--remote-debugging-port=0 binds loopback).
// This file never publishes the port and never speaks to a remote host.
import { spawn } from 'node:child_process';
import { READ_TIMEOUT_MS } from '../../specs/browser/open-read.gen.ts';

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
    const args = [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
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

export async function runOpenRead({ chromeBin, userDataDir, url, log = () => {} }) {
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
