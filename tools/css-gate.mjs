#!/usr/bin/env node
// css-gate — does a CSS change keep every deck looking exactly the same? The css-architecture line's "looks the same"
// gate (engineering/decisions/2026-12-05-css-architecture.md §5).
//
// It builds the base commit in a git worktree, exports every deck with the base's CLI and with this tree's CLI, loads
// both exports in Chrome until the runtime settles, and compares every element's full computed style (custom
// properties included, plus ::before, ::after and ::marker; tools/style-gate-lib.mjs pageFingerprintFull). With
// --pixels it also compares a full-page screenshot of each pair byte for byte. Variants: every deck on screen and in
// print; the gallery also in every palette.
//
// Usage:
//   node tools/css-gate.mjs [--base <ref>] [--palettes] [--shapes] [--player] [--pixels] [--jobs 2] [deck.md ...]
//   --base      the commit to compare against (default: the merge base with origin/main)
//   --palettes  also export the gallery in every palette under palettes/
//   --shapes    also export the gallery and data-viz-gallery as square, portrait (tall) and story (strip)
//   --pixels    also compare full-page screenshots
//   --allow-props a,b   custom properties the change adds, left out of the comparison (css-architecture §5);
//                       a name ending in * leaves out every property with that prefix
//   --player    also export PLAYER_DECKS as the HTML player and compare them in light and dark (the player's dark
//               pass rewrites every light-dark() pair, so a CSS or player change can move dark paint the static
//               export never shows). With --player and no deck named, only the player checks run; decks named
//               with --player are checked as the static export, beside the fixed player list. The player's
//               --lp-ld-* slots are not compared (what they paint is).
//   deck.md     decks to check (default: examples/*.md and the gallery)
// Needs `npm run build` in this tree. The base worktree hard-links this tree's node_modules and runs its own
// build. A no-op change must report 0 differences: run it with --base HEAD to prove the gate reads 0.
// Exit: 0 when every pair matches, 2 when the base build fails, 1 when any pair differs (each difference is printed with its element path and the first
// property that changed).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluateSettled, openSettled, pageElementDetail, pageFingerprintFull } from './style-gate-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'docs/node_modules/@playwright/test/index.mjs')).href);
const argv = process.argv.slice(2);
const valued = new Set(['--base', '--jobs', '--allow-props']);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const ALLOW = (opt('--allow-props', '') || '').split(',').map((p) => p.trim()).filter(Boolean);
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const BASE = opt('--base', null) || git('merge-base', 'HEAD', 'origin/main');
const JOBS = Number(opt('--jobs', 2));
const GALLERY = 'test/integration/baseline-decks/gallery.md';
// The decks the player check exports: the chart finishes and marks the dark pass rewrites most, the gallery, and the
// jargon gallery, a whole everyday deck (#3958 was checked on these).
const PLAYER_DECKS = [
  'examples/data-viz-gallery.md',
  'examples/kanban-chart-redesign.md',
  'examples/chart-finish-split.md',
  'examples/marks.md',
  'examples/diverging-marks.md',
  'examples/gallery-jargon.md',
  'examples/player-dark-component-tokens.md',
  GALLERY,
];
const PLAYER = argv.includes('--player');
let decks = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));
if (!decks.length && !PLAYER) decks = [...fs.readdirSync(path.join(ROOT, 'examples')).filter((f) => f.endsWith('.md')).map((f) => `examples/${f}`), GALLERY];

// The base tree: a worktree at BASE, sharing node_modules, with its own dist/.
const baseSha = git('rev-parse', BASE);
const BASE_DIR = path.join(ROOT, '.scratch', 'css-gate', baseSha.slice(0, 12));
if (!fs.existsSync(path.join(BASE_DIR, 'dist', 'lattice-min.css'))) {
  if (!fs.existsSync(BASE_DIR)) git('worktree', 'add', '--detach', BASE_DIR, baseSha);
  for (const nm of ['node_modules', 'docs/node_modules']) {
    const to = path.join(BASE_DIR, nm);
    // Hard links, not a symlink: through a symlink esbuild reports real paths outside the tree, and the agent-kit
    // step can no longer read its bundled packages.
    if (!fs.existsSync(to)) execFileSync('cp', ['-al', path.join(ROOT, nm), to]);
  }
  console.log(`css-gate: building base ${baseSha.slice(0, 9)} in ${path.relative(ROOT, BASE_DIR)}`);
  try {
    execFileSync('npm', ['run', 'build'], { cwd: BASE_DIR, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 << 20 });
  } catch (e) {
    console.error(`css-gate: the base build failed; its log ends:\n${String(e.stdout).split('\n').slice(-20).join('\n')}`);
    process.exit(2);
  }
}

const jobs = [
  ...decks.flatMap((d) => [
    { deck: d, args: [], media: 'screen' },
    { deck: d, args: [], media: 'print' },
  ]),
  // Non-wide shapes: a rule narrowed to the tall, square or strip family never applies on a 16:9 deck.
  ...(argv.includes('--shapes')
    ? ['square', 'portrait', 'story'].flatMap((size) =>
        [GALLERY, 'examples/data-viz-gallery.md'].map((deck) => ({ deck, args: ['--size', size], media: 'screen' })),
      )
    : []),
  ...(argv.includes('--palettes')
    ? fs
        .readdirSync(path.join(ROOT, 'palettes'))
        .filter((p) => fs.existsSync(path.join(ROOT, 'palettes', p, `${p}.css`)))
        .map((p) => ({ deck: GALLERY, args: ['--palette', p], media: 'screen' }))
    : []),
  ...(PLAYER ? PLAYER_DECKS.flatMap((deck) => ['light', 'dark'].map((scheme) => ({ deck, args: ['--player'], media: 'screen', scheme }))) : []),
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'css-gate-'));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const diffs = [];
let failed = 0;

function exportWith(tree, job, out) {
  execFileSync(process.execPath, [path.join(tree, 'lattice.js'), path.join(ROOT, job.deck), out, ...job.args], {
    cwd: tree,
    stdio: 'ignore',
    timeout: 300_000,
  });
}

// A page taller than Chrome's capture limit (about 16k px) cannot be shot in one piece: hash it in bands.
async function shotHash(page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  const hash = crypto.createHash('sha1');
  for (let y = 0; y < height; y += 8000) {
    hash.update(await page.screenshot({ fullPage: true, clip: { x: 0, y, width, height: Math.min(8000, height - y) } }));
  }
  return hash.digest('hex');
}

async function read(file, media, scheme) {
  const page = await openSettled(browser, file);
  await page.emulateMedia({ media, ...(scheme ? { colorScheme: scheme } : {}) });
  // Reach the scheme the way a viewer does: the system setting above, then the player's own toggle if the
  // deck still shows the other one. The click runs the player's applyScheme (attribute, inline color-scheme,
  // deck mode), so the gate reads a state a viewer can see.
  if (scheme) {
    const now = await page.evaluate(() => document.documentElement.getAttribute('data-lp-scheme'));
    if (now !== scheme) await page.evaluate(() => document.getElementById('lp-mode').click());
    const got = await page.evaluate(() => [document.documentElement.getAttribute('data-lp-scheme'), getComputedStyle(document.documentElement).colorScheme]);
    if (got[0] !== scheme || got[1] !== scheme) throw new Error(`player did not reach ${scheme}: ${got.join(' / ')}`);
  }
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  // Images resolve against a tree root: lib/samples against each tree's own, a deck's media against the
  // deck's folder in this tree, from either export. So strip both roots on both sides, the base first
  // because it sits inside this tree (.scratch/css-gate/<sha>).
  // The player numbers its `--lp-ld-*` slots by rule, so a rule it drops renumbers the rest: compare what they paint.
  const name = { strip: [path.basename(file), BASE_DIR, ROOT], skip: scheme ? [...ALLOW, '--lp-ld-*'] : ALLOW };
  const prints = await evaluateSettled(page, pageFingerprintFull, name);
  const shot = argv.includes('--pixels') && media === 'screen' ? await shotHash(page) : null;
  return { page, name, prints, shot };
}

async function check(job, n) {
  const label = [job.deck, ...job.args, job.media, ...(job.scheme ? [job.scheme] : [])].join(' ');
  const a = path.join(tmp, `${n}-a.html`);
  const b = path.join(tmp, `${n}-b.html`);
  try {
    exportWith(BASE_DIR, job, a);
    exportWith(ROOT, job, b);
    const A = await read(a, job.media, job.scheme);
    const B = await read(b, job.media, job.scheme);
    const bad = [];
    if (A.prints.length !== B.prints.length) bad.push(`element count ${A.prints.length} → ${B.prints.length}`);
    else {
      for (let i = 0; i < A.prints.length && bad.length < 3; i++) {
        if (A.prints[i] === B.prints[i]) continue;
        const da = await evaluateSettled(A.page, pageElementDetail, [i, A.name]);
        const db = await evaluateSettled(B.page, pageElementDetail, [i, B.name]);
        const k = Object.keys({ ...da.props, ...db.props }).find((p) => da.props[p] !== db.props[p]);
        bad.push(`${da.path}: ${k} "${da.props[k]}" → "${db.props[k]}"`);
      }
      const count = A.prints.filter((h, i) => h !== B.prints[i]).length;
      if (count) bad.unshift(`${count} of ${A.prints.length} elements differ`);
    }
    if (A.shot && A.shot !== B.shot) bad.push('full-page screenshot differs');
    await A.page.close();
    await B.page.close();
    if (bad.length) diffs.push({ label, bad });
    console.log(`${n + 1}/${jobs.length} ${label}: ${bad.length ? 'DIFFERS' : 'same'}`);
  } catch (e) {
    failed++;
    console.log(`${n + 1}/${jobs.length} ${label}: FAILED ${String(e.message).split('\n')[0]}`);
  } finally {
    fs.rmSync(a, { force: true });
    fs.rmSync(b, { force: true });
  }
}

let next = 0;
try {
  await Promise.all(
    Array.from({ length: JOBS }, async () => {
      while (next < jobs.length) {
        const n = next++;
        await check(jobs[n], n);
      }
    }),
  );
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\ncss-gate: base ${baseSha.slice(0, 9)} vs this tree · ${jobs.length} checks · ${diffs.length} differ · ${failed} failed${ALLOW.length ? ` · not compared: ${ALLOW.join(', ')}` : ''}${PLAYER ? ' · player slots --lp-ld-* not compared' : ''}`);
for (const d of diffs) console.log(`\n${d.label}\n  ${d.bad.join('\n  ')}`);
process.exit(diffs.length || failed ? 1 : 0);
