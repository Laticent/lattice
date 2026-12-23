// css-census, second pass: the arms the jsdom pass never matched, tested in Chrome against the CLI's own export.
//
// The first pass (run.sh) renders through the engine in jsdom, so it cannot see what the CLI stamps from files (image
// compositions), what the runtime adds after load (auto-split, legends, callouts), other palettes or host modes. This
// pass exports each deck with `node lattice.js`, loads it in Chrome, waits for it to settle, and tests every
// still-unmatched arm with querySelector in the live page. The gallery is also exported in every palette, in print
// mode and as the HTML player.
//
// Usage:  node tools/css-census/browser-pass.mjs <census dir> [jobs]   (after run.sh; reads arms.json, decks.txt,
//         classified.json; writes browser.json and rewrites classified.json without the arms this pass matched)
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const ROOT = path.resolve(import.meta.dirname, '../..');
const run = promisify(execFile);
const [dir, jobsArg] = process.argv.slice(2);
if (!dir) throw new Error('usage: browser-pass.mjs <census dir> [jobs]');
const JOBS = Number(jobsArg || 2);
const arms = JSON.parse(fs.readFileSync(path.join(dir, 'arms.json'), 'utf8'));
const classified = JSON.parse(fs.readFileSync(path.join(dir, 'classified.json'), 'utf8'));
const decks = fs.readFileSync(path.join(dir, 'decks.txt'), 'utf8').trim().split('\n');
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'docs/node_modules/@playwright/test/index.mjs')).href);

const GALLERY = 'test/integration/baseline-decks/gallery.md';
const palettes = fs
  .readdirSync(path.join(ROOT, 'palettes'))
  .filter((p) => fs.existsSync(path.join(ROOT, 'palettes', p, `${p}.css`)));
const jobs = [
  ...decks.map((d) => ({ deck: d, args: [] })),
  ...palettes.map((p) => ({ deck: GALLERY, args: ['--palette', p] })),
  { deck: GALLERY, args: ['--print'] },
  { deck: GALLERY, args: ['--player'] },
];

const pending = new Set(classified.map((o) => o.i)); // arm ids no render has matched yet
const matchedBy = {}; // arm id -> the first job that matched it
const failed = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'css-census-browser-'));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });

async function one(job, n) {
  const label = [job.deck, ...job.args].join(' ');
  const out = path.join(tmp, `${n}.html`);
  try {
    // LATTICE_CSS_TRIM=off: this measures the export, so it renders the full sheet (tools/audit-reading-size.js render() has the why).
    await run('node', ['lattice.js', job.deck, out, ...job.args], { cwd: ROOT, timeout: 300_000, maxBuffer: 1 << 26, env: { ...process.env, LATTICE_CSS_TRIM: 'off' } });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      await page.goto(`file://${out}`, { waitUntil: 'load', timeout: 120_000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((r) => setTimeout(r, 1500)); // runtime passes (auto-split, legends, callouts) settle
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      });
      const ids = [...pending];
      const hit = await page.evaluate(
        ({ ids, qs }) =>
          ids.filter((_id, k) => {
            try {
              return document.querySelector(qs[k]) !== null;
            } catch {
              return false;
            }
          }),
        { ids, qs: ids.map((i) => arms[i].q) },
      );
      for (const i of hit) {
        if (pending.delete(i)) matchedBy[i] = label;
      }
      console.log(`${n + 1}/${jobs.length} ${label}: +${hit.length}, ${pending.size} left`);
    } finally {
      await page.close();
      fs.rmSync(out, { force: true });
    }
  } catch (e) {
    failed.push({ job: label, error: String(e.message || e).slice(0, 300) });
    console.log(`${n + 1}/${jobs.length} ${label}: FAILED ${String(e.message || e).split('\n')[0]}`);
  }
}

let next = 0;
try {
  await Promise.all(
    Array.from({ length: JOBS }, async () => {
      while (next < jobs.length) {
        const n = next++;
        await one(jobs[n], n);
      }
    }),
  );
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

fs.writeFileSync(path.join(dir, 'browser.json'), JSON.stringify({ jobs: jobs.length, failed, matchedBy }, null, 1));
fs.writeFileSync(path.join(dir, 'classified.json'), JSON.stringify(classified.filter((o) => pending.has(o.i)), null, 1));
const kb = (xs) => (xs.reduce((s, o) => s + o.bytes, 0) / 1024).toFixed(1);
const before = classified;
const after = classified.filter((o) => pending.has(o.i));
console.log(`browser pass: ${jobs.length} jobs, ${failed.length} failed`);
console.log(`never-matched arms: ${before.length} (${kb(before)} KB) -> ${after.length} (${kb(after)} KB)`);
