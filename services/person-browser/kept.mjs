// For CI, inside a running pod: `kept.mjs set` signs in, `kept.mjs` prints what is left.
// A headless Chromium writes its logins on any signal, the real one in the pod does not.
const at = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const ws = new WebSocket(at.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
const ask = (method, params = {}) => new Promise((r) => {
    ws.onmessage = (e) => r(JSON.parse(e.data).result);
    ws.send(JSON.stringify({ id: 1, method, params }));
});
if (process.argv[2] === 'set') await ask('Storage.setCookies', { cookies: [{ name: 'login', value: 'kept', domain: 'example.com', path: '/', expires: Date.now() / 1000 + 9999 }] });
console.log((await ask('Storage.getCookies')).cookies.find((c) => c.name === 'login')?.value ?? 'lost');
process.exit(0);
