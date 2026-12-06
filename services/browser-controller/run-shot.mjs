// run-shot.mjs: one-page screenshot runner (plumbing, no thresholds).
//
// Usage: node run-shot.mjs <url> <out.png> [width] [height]
//
// Drives services/browser-controller/controller.mjs over CDP exactly like
// the M2 runner does: launch (binary found by chrome-bin.mjs), navigate,
// read the title, capture proof pixels, write the PNG plus a small
// evidence RESULT.json. It decides nothing; it only records what happened.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runOpenRead } from './controller.mjs';
import { findChromeBin } from './chrome-bin.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const trace = [];
function log(entry) {
    const line = { at: new Date().toISOString(), ...entry };
    trace.push(line);
    console.log(JSON.stringify(line));
}

async function main() {
    const [url, outPath, widthArg, heightArg] = process.argv.slice(2);
    if (!url || !outPath) {
        console.error('usage: node run-shot.mjs <url> <out.png> [width] [height]');
        process.exit(2);
    }
    const width = parseInt(widthArg || '1440', 10);
    const height = parseInt(heightArg || '900', 10);
    const chromeBin = findChromeBin({ log });

    // Viewport shaping happens before navigation so the capture is sized.
    const shaped = await runOpenRead({
        chromeBin,
        userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 't27b-shot-profile-')),
        url,
        log,
        screenshot: true,
        viewport: { width, height },
        settleMs: 3000,
    });

    const png = Buffer.from(shaped.screenshotBase64, 'base64');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, png);
    log({ event: 'png_written', path: outPath, bytes: png.length, title: shaped.title, navigateMs: shaped.navigateMs });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.join(repoRoot, 'evidence', 'shot', stamp);
    fs.mkdirSync(dir, { recursive: true });
    const result = {
        goal: 'RUN_SHOT_ONE_PAGE',
        url,
        out: outPath,
        viewport: { width, height },
        title: shaped.title,
        navigateMs: shaped.navigateMs,
        readMs: shaped.readMs,
        pngBytes: png.length,
        chromeBin,
        at: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(dir, 'RESULT.json'), JSON.stringify(result, null, 2));
    fs.writeFileSync(path.join(dir, 'RUN.log'), trace.map((e) => JSON.stringify(e)).join('\n') + '\n');
    console.log(result.evidencePath = path.join(dir, 'RESULT.json'));
    console.log(`shot: ${outPath} (${png.length} bytes)`);
}

main().catch((e) => {
    console.error(`run-shot failed: ${e.message}`);
    process.exit(1);
});
