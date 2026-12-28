// The window of one viewer: pictures of the page in front, and their hands.
import * as SPEC from '../../specs/browser/person-browser.gen.ts';
import * as RULE from '../../specs/browser/person-browser.logic.ts';
import { Page, addressOf, pages } from './browser.mjs';

const whole = (v) => Math.max(0, Math.min(1e6, Math.round(Number(v) || 0)));
const FOCUS = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  if (!e) return null;
  if (e.tagName === 'SELECT' && !e.multiple) { const r = e.getBoundingClientRect();
    return { select: [...e.options].slice(0, 300).map(o => o.label.slice(0, 120)), at: e.selectedIndex, x: r.left, y: r.bottom }; }
  return { type: e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(button|submit|checkbox|radio|range|color|file|image|reset)$/.test(e.type)) }; })()`;
const pick = (i) => `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  if (e?.tagName !== 'SELECT' || !e.options[${i}]) return; e.selectedIndex = ${i};
  e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`;

const seen = { width: SPEC.MAX_WIDTH, height: SPEC.MAX_HEIGHT };
/** The shape the last viewer gave the page. */
export const shape = () => ({ ...seen });

export function openWindow(ws) {
    let page = null, scale = 1, size = null, closed = false, moving = null, told = '', asked = false;
    const tell = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
    const quiet = (p) => p?.catch?.(() => {});

    const lay = () => size && page && quiet(page.send('Emulation.setDeviceMetricsOverride', {
        ...size, deviceScaleFactor: scale, mobile: false,
    }));
    const cast = async () => {
        if (!page || !size || !RULE.cast_runs(closed ? 0 : 1)) return;
        await quiet(page.send('Page.stopScreencast'));
        await quiet(page.send('Page.startScreencast', {
            format: 'jpeg', quality: SPEC.FRAME_QUALITY, everyNthFrame: 1,
            maxWidth: size.width * scale, maxHeight: size.height * scale,
        }));
    };
    const where = async (target) => {
        const h = await page?.send('Page.getNavigationHistory').catch(() => null);
        const now = JSON.stringify({ t: 'page', url: target.url, title: target.title, back: (h?.currentIndex ?? 0) > 0, forward: h ? h.currentIndex < h.entries.length - 1 : false });
        if (now !== told && ws.readyState === 1) ws.send(told = now);
    };
    const show = async (target) => {
        page?.close();
        page = null;
        const next = await new Page(target.id).open();
        if (closed) return next.close();
        next.on('Page.screencastFrame', ({ data, sessionId }) => {
            quiet(next.send('Page.screencastFrameAck', { sessionId }));
            if (page === next && RULE.send_frame(ws.bufferedAmount)) ws.send(Buffer.from(data, 'base64'));
        }).on('Page.javascriptDialogOpening', ({ type, message }) => {
            if (closed || ws.readyState !== 1) return quiet(next.send('Page.handleJavaScriptDialog', { accept: RULE.answer_alone(type === 'alert') }));
            asked = true;
            tell({ t: 'question', kind: type, words: String(message).slice(0, 600) });
        }).on('Page.javascriptDialogClosed', () => { asked = false; tell({ t: 'answered' }); })
            .on('gone', () => { if (page === next) page = null; });
        page = next;
        await quiet(next.send('Page.enable'));
        await lay();
        await cast();
    };
    // One look at a time; the next starts after this one ended.
    const follow = async () => {
        try {
            const [front] = await pages();
            if (front && front.id !== page?.id) await show(front);
            if (front && page) await where(front);
        } catch { /* the browser is starting or going away: ask again */ }
        if (!closed) moving = setTimeout(follow, SPEC.FOLLOW_MS);
    };

    const mouse = (type, m, more = {}) => page && quiet(page.send('Input.dispatchMouseEvent', {
        type, x: Number(m.x) || 0, y: Number(m.y) || 0, modifiers: whole(m.mods) & 15, ...more,
    }));
    const BUTTON = ['left', 'middle', 'right'];
    const hands = {
        async size(m) {
            const next = { width: RULE.side(whole(m.w), SPEC.MAX_WIDTH), height: RULE.side(whole(m.h), SPEC.MAX_HEIGHT) };
            const s = Math.min(SPEC.MAX_SCALE, Math.max(1, Number(m.dpr) || 1));
            if (size && size.width === next.width && size.height === next.height && s === scale) return;
            size = next; scale = s; Object.assign(seen, next);
            await lay(); await cast();
            tell({ t: 'size', ...size });
        },
        move: (m) => mouse('mouseMoved', m, { button: m.held ? 'left' : 'none', buttons: m.held ? 1 : 0 }),
        down: (m) => mouse('mousePressed', m, { button: BUTTON[m.b] ?? 'left', buttons: 1, clickCount: Math.min(3, whole(m.n) || 1) }),
        async up(m) {
            await mouse('mouseReleased', m, { button: BUTTON[m.b] ?? 'left', clickCount: Math.min(3, whole(m.n) || 1) });
            // Not waited for: a page that asks a question answers nothing else.
            page?.ask(FOCUS).then((f) => tell({ t: 'focus', type: Boolean(f?.type), select: f?.select, at: f?.at, x: f?.x, y: f?.y })).catch(() => {});
        },
        wheel: (m) => mouse('mouseWheel', m, { deltaX: Number(m.dx) || 0, deltaY: Number(m.dy) || 0 }),
        key: async (m) => {
            const k = { key: String(m.key).slice(0, 32), code: String(m.code ?? '').slice(0, 32), windowsVirtualKeyCode: whole(m.kc) & 255, modifiers: whole(m.mods) & 15 };
            const text = k.key === 'Enter' ? '\r' : undefined;
            await quiet(page?.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...k, ...(k.modifiers & 2 && k.key === 'a' ? { commands: ['selectAll'] } : {}) }));
            await quiet(page?.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k }));
        },
        text: (m) => RULE.text_fits(String(m.text ?? '').length) && quiet(page?.send('Input.insertText', { text: String(m.text) })),
        pick: (m) => quiet(page?.ask(pick(whole(m.i)))),
        async go(m) {
            const url = addressOf(m.to);
            if (!url) return tell({ t: 'refused' });
            await quiet(page?.send('Page.navigate', { url }));
        },
        async step(m) {
            const h = await page?.send('Page.getNavigationHistory').catch(() => null);
            const e = h?.entries[h.currentIndex + (m.by < 0 ? -1 : 1)];
            if (e) await quiet(page.send('Page.navigateToHistoryEntry', { entryId: e.id }));
        },
        reload: () => quiet(page?.send('Page.reload')),
        answer: (m) => quiet(page?.send('Page.handleJavaScriptDialog', { accept: m.yes === true, promptText: String(m.text ?? '') })),
    };
    // In order: a release must not overtake its press.
    let turn = Promise.resolve();
    ws.on('message', (raw) => {
        let m;
        try { m = JSON.parse(String(raw)); } catch { return; }
        // The answer goes past the queue: the press that raised the question waits in it.
        if (m?.t === 'answer') return void hands.answer(m);
        if (Object.hasOwn(hands, m?.t)) turn = turn.then(() => hands[m.t](m)).catch(() => {});
    });
    ws.on('close', async () => {
        closed = true;
        clearTimeout(moving);
        const last = page;
        page = null;
        // Nobody is left to say yes, and an open question stops the page.
        if (asked) await quiet(last?.send('Page.handleJavaScriptDialog', { accept: RULE.answer_alone(false) }));
        last?.close();
    });
    void follow();
}
