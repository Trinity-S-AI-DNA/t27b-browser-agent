// node --test services/person-browser/   (CHROME_BIN names a local Chromium)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import * as SPEC from '../../specs/browser/person-browser.gen.ts';
import { addressOf, startChromium } from './browser.mjs';

test('the address bar: web opens, words are searched, our machine is refused', () => {
    assert.equal(addressOf('https://t27.ai/x'), 'https://t27.ai/x');
    assert.equal(addressOf('t27.ai'), 'https://t27.ai');
    assert.equal(addressOf('t27.ai:8443/a'), 'https://t27.ai:8443/a');
    assert.equal(addressOf('ternary computer'), `${SPEC.SEARCH}ternary%20computer`);
    for (const no of ['', 'file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', 'http://127.0.0.1:8080', 'http://2130706433/', 'http://0x7f.1/', 'localhost:3010', 'http://localhost./', '[::1]:9222', 'http://172.17.0.1:32771'])
        assert.equal(addressOf(no), null, no);
});

test('a start that opens no page is made once more, and not for ever', async () => {
    const run = async (...answers) => {
        const did = [];
        await startChromium({}, { launch: async () => did.push('start'), opened: async () => answers.shift(), stop: async () => did.push('stop') });
        return did.join(' ');
    };
    assert.equal(await run(true), 'start');
    assert.equal(await run(false, true), 'start stop start');
    assert.equal(await run(false, false), 'start stop start');
});

const bin = process.env.CHROME_BIN;
const PORT = 18080, profile = mkdtempSync(path.join(os.tmpdir(), 't27b-'));
let child, log = '';
const live = { skip: bin ? false : 'CHROME_BIN is not set' };
const up = async () => {
    child = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname], { env: { ...process.env, PORT, T27B_VIEW_TOKEN: 'view', T27B_ADMIN_TOKEN: 'admin', T27B_PROFILE: profile, T27B_HEADLESS: '1' } });
    child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
    for (let i = 0; i < 100 && !log.includes('window on'); i++) await new Promise((r) => setTimeout(r, 200));
    assert.match(log, /window on/, log);
};
const down = async () => { const t = Date.now(), gone = new Promise((r) => child.once('exit', r)); child.kill('SIGTERM'); assert.equal(await gone, 0); log = ''; return Date.now() - t; };
const look = (password = 'view') => new Promise((ok, no) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?password=${password}`), got = { frames: [], said: [] };
    ws.on('message', (d, binary) => (binary ? got.frames.push(d) : got.said.push(JSON.parse(String(d)))));
    ws.on('open', () => ok({ ws, got, send: (o) => ws.send(JSON.stringify(o)), until: async (f, what) => { for (let i = 0; i < 100; i++) { const v = f(got); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`never: ${what}; ${JSON.stringify(got.said.slice(-3))}`); } }));
    ws.on('error', no);
});
const cdp = async (expression) => {
    const { Page, pages } = await import('./browser.mjs');
    const p = await new Page((await pages())[0].id).open();
    try { return await p.ask(expression); } finally { p.close(); }
};
if (bin) { before(up); after(async () => { await down(); rmSync(profile, { recursive: true, force: true }); }); }

test('without the right password there is no window', live, async () => {
    await assert.rejects(look('wrong'), /401/);
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/login`, { method: 'POST', body: '{"password":"view"}' })).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/room/screen/shot.jpg`)).status, 401);
});

test('a press, a word, a list and a question reach the page, and pictures come back', live, async () => {
    const v = await look();
    v.send({ t: 'size', w: 390, h: 700, dpr: 2 });
    await v.until((g) => g.frames.length, 'a picture');
    await cdp(`document.open(); document.write('<body style="margin:0"><input id=a style="position:absolute;left:0;top:0;width:200px;height:40px"><select id=s style="position:absolute;left:0;top:60px;width:200px;height:40px"><option>one<option>two</select><button style="position:absolute;left:0;top:120px;width:200px;height:40px" onclick="window.said=confirm(\\'sure?\\')">b</button>'); document.close(); 1`);
    assert.equal(await cdp('innerWidth'), 390);
    const press = (x, y) => { v.send({ t: 'down', x, y, b: 0, n: 1 }); v.send({ t: 'up', x, y, b: 0, n: 1 }); };
    press(50, 20);
    await v.until((g) => g.said.some((m) => m.t === 'focus' && m.type), 'a field in focus');
    v.send({ t: 'text', text: 'hello' });
    v.send({ t: 'key', key: 'Backspace', code: 'Backspace', kc: 8 });
    for (let i = 0; i < 30 && (await cdp('a.value')) !== 'hell'; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(await cdp('a.value'), 'hell');
    await cdp('s.focus()');
    v.send({ t: 'up', x: 300, y: 600, b: 0, n: 1 });
    const list = await v.until((g) => g.said.find((m) => m.select), 'the list');
    assert.deepEqual(list.select, ['one', 'two']);
    v.send({ t: 'pick', i: 1 });
    for (let i = 0; i < 30 && (await cdp('s.value')) !== 'two'; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(await cdp('s.value'), 'two');
    press(50, 140);
    await v.until((g) => g.said.some((m) => m.t === 'question' && m.words === 'sure?'), 'the question');
    v.send({ t: 'answer', yes: true });
    await v.until((g) => g.said.some((m) => m.t === 'answered'), 'the answer');
    assert.equal(await cdp('window.said'), true);
    // A viewer who leaves with a question open leaves a no, not a stopped page.
    const gone = await look();
    gone.send({ t: 'size', w: 390, h: 700, dpr: 1 });
    await gone.until((g) => g.frames.length, 'a picture for the second viewer');
    gone.ws.close();
    v.send({ t: 'go', to: 'http://127.0.0.1:9222/json' });
    await v.until((g) => g.said.some((m) => m.t === 'refused'), 'the refusal');
    v.ws.close();
});

test('a question left open is a no, and the page lives on', live, async () => {
    const v = await look();
    v.send({ t: 'size', w: 390, h: 700, dpr: 1 });
    await v.until((g) => g.frames.length, 'a picture');
    v.send({ t: 'down', x: 50, y: 140, b: 0, n: 1 });
    v.send({ t: 'up', x: 50, y: 140, b: 0, n: 1 });
    await v.until((g) => g.said.some((m) => m.t === 'question'), 'the question');
    v.ws.close();
    assert.equal(await cdp('window.said'), false);
});

test('the window follows the page an agent opens', live, async () => {
    const v = await look();
    v.send({ t: 'size', w: 800, h: 600, dpr: 1 });
    await fetch(`http://127.0.0.1:${SPEC.CDP_PORT}/json/new?${encodeURIComponent('data:text/html,<title>agent</title>')}`, { method: 'PUT' });
    await v.until((g) => g.said.some((m) => m.t === 'page' && m.title === 'agent'), 'the page of the agent');
    v.ws.close();
});

test('a login outlives the end of the browser', live, async () => {
    const { Page, pages } = await import('./browser.mjs');
    const p = await new Page((await pages())[0].id).open();
    await p.send('Network.setCookie', { name: 'login', value: 'kept', domain: 'example.com', path: '/', expires: Date.now() / 1000 + 9999 });
    p.close();
    assert.ok((await down()) < SPEC.CLOSE_MS, 'ended by itself');
    await up();
    const n = await new Page((await pages())[0].id).open();
    const { cookies } = await n.send('Network.getCookies', { urls: ['http://example.com/'] });
    n.close();
    assert.equal(cookies.find((c) => c.name === 'login')?.value, 'kept');
});
