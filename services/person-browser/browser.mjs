// person-browser: one Chromium of one person, and the pages in it.
//
// Plumbing. Every number and every yes/no comes from
// specs/browser/person-browser.t27 (the .gen.ts door and the .logic.ts judge).
// The debugging port is Chromium's own loopback one; nothing here publishes it.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import * as SPEC from '../../specs/browser/person-browser.gen.ts';
import * as RULE from '../../specs/browser/person-browser.logic.ts';

const CDP = `http://127.0.0.1:${SPEC.CDP_PORT}`;
const OURS = new Set(SPEC.CLOSED_HOSTS);

/** The words of the address bar as an address to open, or null: refused. */
export function addressOf(words) {
    const said = String(words ?? '').trim();
    const scheme = /^([a-z][a-z0-9+.-]*):(?!\d+(\/|$))/i.exec(said)?.[1]?.toLowerCase();
    const web = scheme === 'http' || scheme === 'https';
    const hostish = !/\s/.test(said) && /^(\[[0-9a-f:]+\]|localhost|[^/?#:]+\.[^/?#:.]+)(:\d+)?([/?#]|$)/i.test(said);
    let host = '';
    try {
        host = new URL(web ? said : `https://${said}`).hostname.replace(/\.$/, '');
    } catch { /* not an address at all */ }
    switch (RULE.address_kind(Boolean(scheme), web, hostish, (web || hostish) && OURS.has(host), said.length)) {
        case SPEC.AS_IS: return said;
        case SPEC.ADD_HTTPS: return `https://${said}`;
        case SPEC.AS_SEARCH: return SPEC.SEARCH + encodeURIComponent(said);
        default: return null;
    }
}

export const pages = async () =>
    (await (await fetch(`${CDP}/json/list`, { signal: AbortSignal.timeout(5000) })).json())
        .filter((t) => t.type === 'page' && !t.url.startsWith('chrome-extension://'));

/** A session with one page: commands out, events in. */
export class Page {
    #ws; #next = 1; #wait = new Map(); #hear = new Map();
    constructor(id) { this.id = id; }
    async open() {
        this.#ws = new WebSocket(`ws://127.0.0.1:${SPEC.CDP_PORT}/devtools/page/${this.id}`);
        await new Promise((ok, no) => {
            this.#ws.onopen = ok;
            this.#ws.onerror = () => no(new Error('the page did not answer'));
        });
        this.#ws.onclose = () => {
            for (const w of this.#wait.values()) w.no(new Error('the page is gone'));
            this.#wait.clear();
            this.#hear.get('gone')?.();
        };
        this.#ws.onmessage = ({ data }) => {
            const m = JSON.parse(data);
            if (m.id) {
                const w = this.#wait.get(m.id);
                this.#wait.delete(m.id);
                if (m.error) w?.no(new Error(m.error.message));
                else w?.ok(m.result);
            } else this.#hear.get(m.method)?.(m.params);
        };
        return this;
    }
    on(method, fn) { this.#hear.set(method, fn); return this; }
    send(method, params = {}) {
        return new Promise((ok, no) => {
            if (this.#ws.readyState !== 1) return no(new Error('the page is gone'));
            const id = this.#next++;
            this.#wait.set(id, { ok, no });
            this.#ws.send(JSON.stringify({ id, method, params }));
        });
    }
    async ask(expression) {
        return (await this.send('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
    }
    close() { this.#hear.delete('gone'); this.#ws?.close(); }
}

/** Has Chromium really opened its first page? An error page counts, nothing does not. */
export async function firstPageOpened() {
    const until = Date.now() + SPEC.FIRST_PAGE_MS;
    while (Date.now() < until) {
        try {
            const page = await new Page((await pages())[0].id).open();
            const at = await page.ask('location.href').finally(() => page.close());
            if (at && at !== 'about:blank') return true;
        } catch { /* not yet */ }
        await new Promise((r) => setTimeout(r, 200));
    }
    return false;
}

/** Starts Chromium until a page has opened, as often as the spec allows. */
export async function startChromium(how, { launch = launchChromium, opened = firstPageOpened, stop = stopChromium } = {}) {
    for (let starts = 1; ; starts++) {
        const child = await launch(how);
        const page = await opened();
        if (!RULE.start_again(page, starts)) return child;
        console.log('[person-browser] no page opened: starting chromium again');
        await stop(child);
    }
}

/** Starts Chromium on the person's profile and resolves when it answers. */
async function launchChromium({ bin, profile, headless = false }) {
    // Left by a browser that was killed; a new one would refuse the profile.
    for (const f of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) rmSync(path.join(profile, f), { force: true });
    const child = spawn(bin, [
        ...(headless ? ['--headless=new'] : []),
        // The container is the sandbox: no capabilities, a user of its own.
        '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
        '--no-first-run', '--no-default-browser-check', '--password-store=basic',
        '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling',
        '--force-dark-mode', '--hide-scrollbars', '--hide-crash-restore-bubble', '--window-position=0,0',
        `--window-size=${SPEC.MAX_WIDTH},${SPEC.MAX_HEIGHT}`,
        `--remote-debugging-port=${SPEC.CDP_PORT}`, `--user-data-dir=${profile}`,
        SPEC.HOME,
    ], { stdio: 'ignore' });
    const died = new Promise((_, no) => child.once('exit', (c) => no(new Error(`chromium ended (${c})`))));
    died.catch(() => {});
    const until = Date.now() + SPEC.START_MS;
    while (Date.now() < until) {
        const up = await Promise.race([pages().catch(() => null), died]);
        if (up) return child;
        await new Promise((r) => setTimeout(r, 200));
    }
    child.kill('SIGKILL');
    throw new Error('chromium did not start');
}

async function askToClose() {
    const at = await (await fetch(`${CDP}/json/version`, { signal: AbortSignal.timeout(2000) })).json();
    const ws = new WebSocket(at.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no answer')); });
    ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
}

/** Ends it so that the logins are written. */
export async function stopChromium(child) {
    if (child.exitCode !== null) return;
    const gone = new Promise((r) => child.once('exit', r));
    // Asked, not killed: on a signal it leaves in half a second and forgets the
    // logins of the last half minute (measured 2026-12-28).
    await askToClose().catch(() => child.kill('SIGTERM'));
    const hard = setTimeout(() => child.kill('SIGKILL'), SPEC.CLOSE_MS);
    await gone;
    clearTimeout(hard);
}
