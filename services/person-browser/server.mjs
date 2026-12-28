#!/usr/bin/env node
// person-browser: the pod. One Chromium, one window, two passwords.
//
//   GET  /            the window (static; it holds nothing of the person)
//   WS   /ws?password=<view token>      pictures out, hands in
//   POST /api/login   {password: <admin token>} -> {token}
//   GET  /api/room/screen[/shot.jpg]    the shape and one picture, for the broker
//
// The broker of 999-multibots-telegraf stands in front and checks the person.
import { timingSafeEqual, randomBytes } from 'node:crypto';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { WebSocketServer } from 'ws';
import * as SPEC from '../../specs/browser/person-browser.gen.ts';
import { Page, pages, startChromium, stopChromium } from './browser.mjs';
import { openWindow, shape } from './window.mjs';

const { T27B_VIEW_TOKEN: VIEW = '', T27B_ADMIN_TOKEN: ADMIN = '', CHROME_BIN = '/usr/bin/chromium', T27B_PROFILE = '/profile', T27B_HEADLESS } = process.env;
const PORT = Number(process.env.PORT) || SPEC.WINDOW_PORT;
if (!VIEW || !ADMIN) { console.error('T27B_VIEW_TOKEN and T27B_ADMIN_TOKEN are needed'); process.exit(1); }

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const HTML = readFileSync(new URL('./window.html', import.meta.url));
const bearers = new Set();

const chromium = await startChromium({ bin: CHROME_BIN, profile: T27B_PROFILE, headless: Boolean(T27B_HEADLESS) });
console.log('[person-browser] chromium is up');

const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
async function shot() {
    const [front] = await pages();
    const page = await new Page(front.id).open();
    try { return Buffer.from((await page.send('Page.captureScreenshot', { format: 'jpeg', quality: SPEC.FRAME_QUALITY })).data, 'base64'); }
    finally { page.close(); }
}
const server = http.createServer(async (req, res) => {
    const at = req.url.split('?')[0];
    try {
        if (at === '/' && req.method === 'GET') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-t27-window': 'own' });
            return res.end(HTML);
        }
        if (at === '/health') return json(res, 200, { ok: (await pages()).length > 0 });
        if (at === '/api/login' && req.method === 'POST') {
            let raw = '';
            for await (const c of req) { raw += c; if (raw.length > 4096) return json(res, 413, {}); }
            if (!same(JSON.parse(raw).password, ADMIN)) return json(res, 401, {});
            const token = randomBytes(24).toString('base64url');
            bearers.add(token);
            return json(res, 200, { token });
        }
        const bearer = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
        if (!bearers.has(bearer)) return json(res, at.startsWith('/api/') ? 401 : 404, {});
        if (at === '/api/logout') { bearers.delete(bearer); return json(res, 200, {}); }
        if (at === '/api/room/screen/shot.jpg') { const b = await shot(); res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(b); }
        // The window shapes the page itself, so an ask from outside changes nothing.
        if (at === '/api/room/screen') return json(res, 200, { ...shape(), rate: 30 });
        if (at === '/api/room/screen/configurations' || at === '/api/sessions') return json(res, 200, []);
        if (at === '/api/room/settings') return json(res, 200, { locked_controls: false, implicit_hosting: true });
        return json(res, 404, {});
    } catch (e) { if (!res.headersSent) json(res, 502, { error: String(e.message).slice(0, 200) }); }
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname !== '/ws' || !same(u.searchParams.get('password') ?? '', VIEW)) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    wss.handleUpgrade(req, socket, head, openWindow);
});
server.listen(PORT, () => console.log(`[person-browser] window on ${PORT}`));

let ending = false;
const end = async (code) => {
    if (ending) return;
    ending = true;
    for (const c of wss.clients) c.close(1001);
    await stopChromium(chromium);
    process.exit(code);
};
process.on('SIGTERM', () => end(0)).on('SIGINT', () => end(0));
chromium.once('exit', () => end(1));
