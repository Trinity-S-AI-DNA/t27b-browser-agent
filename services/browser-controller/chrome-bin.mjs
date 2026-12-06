// chrome-bin.mjs: locate a local Chromium/Chrome-for-Testing binary.
//
// Plumbing: it holds no thresholds and no predicate. Precedence:
//   1. CHROME_BIN env (explicit override; must exist)
//   2. newest ~/Library/Caches/ms-playwright/chromium-*/ app binary (mac)
//   3. newest .../chromium_headless_shell-*/ binary (mac)
//   4. newest ~/.cache/ms-playwright/chromium-*/ or headless binary (linux)
//   5. /Applications/Google Chrome.app (macOS)
// The first existing path wins. Headless shell is preferred because it is
// the binary Playwright keeps fully linked (the .app main binary on newer
// caches is a small stub that starts but never prints a DevTools line). Runners no longer hard-code a Playwright
// cache version: the cache rotates versions AND its directory layout
// (chrome-mac/Chromium.app vs chrome-mac-arm64/Chrome for Testing.app), so
// a pinned path broke every runner the moment the old build was pruned.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const MAC_APP_LAYOUTS = [
    ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'],
    ['chrome-mac', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
    ['chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
];
const MAC_HEADLESS_LAYOUTS = [
    ['chrome-mac', 'headless_shell'],
    ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell'],
    ['chrome-headless-shell-mac', 'chrome-headless-shell'],
];
const LINUX_APP_LAYOUTS = [
    ['chrome-linux', 'chrome'],
    ['chrome-linux', 'chromium'],
];
const LINUX_HEADLESS_LAYOUTS = [
    ['chrome-headless-shell-linux64', 'chrome-headless-shell'],
    ['chrome-linux', 'headless_shell'],
];

function newestVersioned(root, layouts) {
    if (!fs.existsSync(root)) return null;
    let best = null;
    let bestNum = -1;
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
        const m = /^chromium(_headless_shell)?-(\d+)$/.exec(e.name);
        if (!e.isDirectory() || !m) continue;
        const num = parseInt(m[2], 10);
        if (num <= bestNum) continue;
        for (const layout of layouts) {
            const cand = path.join(root, e.name, ...layout);
            if (fs.existsSync(cand)) {
                best = cand;
                bestNum = num;
                break;
            }
        }
    }
    return best;
}

export function findChromeBin({ log = () => {} } = {}) {
    const env = process.env.CHROME_BIN;
    if (env) {
        if (!fs.existsSync(env)) {
            throw new Error(`CHROME_BIN not found: ${env}`);
        }
        log({ event: 'chrome_bin', source: 'env', path: env });
        return env;
    }
    const pwMac = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
    const pwLinux = path.join(os.homedir(), '.cache', 'ms-playwright');
    const candidates = [
        [newestVersioned(pwMac, MAC_HEADLESS_LAYOUTS), 'playwright-mac-headless'],
        [newestVersioned(pwMac, MAC_APP_LAYOUTS), 'playwright-mac-app'],
        [newestVersioned(pwLinux, LINUX_APP_LAYOUTS), 'playwright-linux-app'],
        [newestVersioned(pwLinux, LINUX_HEADLESS_LAYOUTS), 'playwright-linux-headless'],
        ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'applications-mac'],
    ];
    for (const [cand, source] of candidates) {
        if (cand && fs.existsSync(cand)) {
            log({ event: 'chrome_bin', source, path: cand });
            return cand;
        }
    }
    throw new Error('No local Chromium/Chrome found; install Playwright Chromium or set CHROME_BIN.');
}
