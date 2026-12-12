#!/usr/bin/env node
/**
 * Screenshot a URL to ONE PNG at ONE width — the single-shot form, kept for the scripts and docs
 * that call it. For visual QA, use `npm run look -- <url>` (engineering/visual-review.md §Start
 * here): every width and mode in one run.
 *
 * A thin wrapper over the design kit's capture script, design/kit/src/review-screen/scripts/
 * capture.mjs (the same tool the published review-screen skill ships), so there is one screenshot
 * implementation in the repo, not two.
 *
 * Usage:
 *   node tools/screenshot.js <url> <out.png> [--width N] [--height N]
 *                                            [--full] [--wait <css-selector>]
 *                                            [--delay <ms>] [--storage k=v]
 *
 * Example (after starting the docs dev server on :4321):
 *   node tools/screenshot.js http://127.0.0.1:4321/studio/ \
 *     .scratch/studio.png --width 1440 --height 900
 *
 * `--storage k=v` (repeatable) seeds localStorage BEFORE the first navigation, so
 * the page's own pre-paint script reads it and the shot is of a settled page rather
 * than one caught mid-switch. That is the only way to photograph the docs site on a
 * NON-DEFAULT palette: the palette lives in `lattice-docs-palette` (and the mode in
 * `lattice-docs-mode`), and no route takes it as a query parameter —
 *   --storage lattice-docs-palette=onyx --storage lattice-docs-mode=dark
 *
 * `--full` keeps its old meaning here: the whole page as one PNG, however tall. capture.mjs
 * itself tiles a tall page so no image passes 1920px; this wrapper lifts that cap to match.
 *
 * Then view the PNG with the Read tool (it renders inline) or SendUserFile.
 * Playwright: the docs workspace's (tools/lib/capture-env.js). Chromium: Playwright's own, else CHROME_PATH.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { CAPTURE, captureEnv, captureHint } = require('./lib/capture-env');
// Large enough that one viewport, or one --full page, is never refused or tiled.
const NO_CAP = '100000';

/** Our flags → capture.mjs's. Returns { url, out, width, height, full, args } or { error }. */
function translate(argv) {
  const a = { width: 1440, height: 900, full: false, pass: [] };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--full') a.full = true;
    else if (t === '--width') a.width = Number(argv[++i]);
    else if (t === '--height') a.height = Number(argv[++i]);
    else if (t === '--wait' || t === '--delay' || t === '--storage') a.pass.push(t, argv[++i] ?? '');
    else pos.push(t);
  }
  [a.url, a.out] = pos;
  if (!a.url || !a.out) return { error: 'usage: node tools/screenshot.js <url> <out.png> [--width N] [--height N] [--full] [--wait <sel>] [--delay <ms>] [--storage k=v]' };
  a.args = ['web', a.url, '--widths', String(a.width), '--height', String(a.height), '--modes', 'light', '--max-edge', NO_CAP, ...(a.full ? ['--full'] : []), ...a.pass];
  return a;
}

function main() {
  const a = translate(process.argv.slice(2));
  if (a.error) {
    console.error(a.error);
    return 2;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshot-'));
  try {
    const r = spawnSync(process.execPath, [CAPTURE, ...a.args, '--out', tmp], { encoding: 'utf8', env: captureEnv() });
    if (r.status !== 0) {
      process.stderr.write(r.stderr || r.stdout);
      if (r.status === 2 && /needs Playwright/.test(r.stderr) && captureHint()) console.error(captureHint());
      console.error('screenshot failed');
      return r.status ?? 1;
    }
    const shots = fs.readdirSync(tmp).filter((f) => f.endsWith('.png'));
    if (shots.length !== 1) {
      console.error(`screenshot failed: expected one PNG, capture wrote ${shots.length}`);
      return 1;
    }
    fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
    fs.copyFileSync(path.join(tmp, shots[0]), a.out);
    const { size } = fs.statSync(a.out);
    console.log(`screenshot: ${a.out} (${a.width}x${a.height}${a.full ? ', full-page' : ''}, ${size} bytes)`);
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (require.main === module) process.exitCode = main();
module.exports = { translate };
