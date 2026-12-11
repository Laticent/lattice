/**
 * Integration: `--grid` draws the A1–H8 author grid over every picture, and its cells agree with the addresses.
 *
 * Authors cannot guess which cell is `C3` (engineering/decisions/2026-12-09-image-callouts.md § 4.6), so `--grid` lays
 * the grid `@callout{for=…}` names over every picture a slide places, through the same geometry the callouts were
 * placed with (lib/transformers/picture-callouts-place.js `drawGrids`). This renders the demo deck with and without the
 * flag, and on the shore slide (`for=B2` … `for=G7`, a matted gallery panel) reads each mark's center and the grid's
 * own lines: every mark lies at the center of the cell its address names.
 *
 * FALSIFIABLE: without `--grid` no grid is drawn; and a grid cut from the panel's outer box instead of the picture
 * (the mat is the panel's border) moves the lines by up to the mat's width, which takes every mark off its cell's center. Needs Chromium.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const puppeteer = require('puppeteer');

const ROOT = path.join(__dirname, '..', '..', '..');
const DECK = path.join(ROOT, 'examples', 'image-callouts.md');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-picture-grid-'));
let browser;

async function open(file) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.goto(`file://${file}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.querySelectorAll('ol.picture-callouts[data-placed]').length === document.querySelectorAll('ol.picture-callouts').length);
  return page;
}

function render(name, args) {
  const out = path.join(tmp, `${name}.html`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), DECK, out, '--quiet', ...args], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return out;
}

before(async () => {
  browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
});

after(async () => {
  await browser?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('without --grid the export draws no grid', async () => {
  const page = await open(render('plain', []));
  // Give a grid pass every chance to have run: the placement settled above, and one more frame.
  await page.evaluate(() => new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d))));
  assert.equal(await page.evaluate(() => document.querySelectorAll('.picture-callouts-grid').length), 0);
  await page.close();
});

test('with --grid every picture gets a grid, and each for= mark lies in the cell it names', async () => {
  const page = await open(render('grid', ['--grid']));
  await page.waitForFunction(() => document.querySelectorAll('.picture-callouts-grid').length === document.querySelectorAll('section > .lattice-bg').length);
  const shore = await page.evaluate(() => {
    const sec = [...document.querySelectorAll('section')].find((s) => /Every part of the shore/.test(s.textContent));
    const d = sec.querySelector('.picture-callouts-grid path.cartiglio-grid-line').getAttribute('d');
    const xs = [...d.matchAll(/M([\d.]+) [\d.]+V/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    const ys = [...d.matchAll(/M[\d.]+ ([\d.]+)H/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    const marks = [...sec.querySelectorAll('.picture-callouts-art circle.cartiglio-ink')].map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]);
    return { xs, ys, marks };
  });
  assert.equal(shore.xs.length, 7);
  assert.equal(shore.ys.length, 7);
  const cellOf = ([x, y]) => `${'ABCDEFGH'[shore.xs.filter((v) => v < x).length]}${shore.ys.filter((v) => v < y).length + 1}`;
  // examples/image-callouts.md: Facilities B2, Catering D3, Security F3, Transport B6, Photography E6, First aid G7.
  const named = ['B2', 'D3', 'F3', 'B6', 'E6', 'G7'];
  assert.deepEqual(shore.marks.map(cellOf), named);
  // A cell's mark sits at the cell's center (§ 3), so the grid's lines must frame it evenly: within 1.5px, read off the
  // grid as drawn. A grid cut from the wrong box keeps each mark in its cell but off its center.
  named.forEach((cell, i) => {
    const c = 'ABCDEFGH'.indexOf(cell[0]);
    const r = Number(cell[1]) - 1;
    const center = [(shore.xs[c - 1] + shore.xs[c]) / 2, (shore.ys[r - 1] + shore.ys[r]) / 2];
    const [x, y] = shore.marks[i];
    assert.ok(Math.abs(x - center[0]) < 1.5 && Math.abs(y - center[1]) < 1.5, `${cell}: mark at ${x},${y}, cell center at ${center.join(',')}`);
  });
  await page.close();
});

test('a pass over an already placed page writes no node, so it cannot feed the runtime observer that re-runs it', async () => {
  const page = await open(render('idem', ['--grid']));
  await page.waitForFunction(() => document.querySelectorAll('.picture-callouts-grid').length === document.querySelectorAll('section > .lattice-bg').length);
  // The runtime re-runs the content passes on any node added or removed (lib/runtime/index.js). A pass that replaced its
  // overlays every time redrew them about six times a second, forever, in the Studio (the checker's finding on P4).
  const writes = await page.evaluate(async () => {
    const P = globalThis.__latticePictureCallouts;
    // Records reach the callback at the next microtask, and the await below yields one: keep what it delivers.
    const records = [];
    const mo = new MutationObserver((rs) => records.push(...rs));
    mo.observe(document.body, { subtree: true, childList: true });
    P.placeAll(document);
    await P.drawGrids(document);
    records.push(...mo.takeRecords());
    mo.disconnect();
    return records.map((r) => `${r.target.className || r.target.nodeName}: +${r.addedNodes.length} -${r.removedNodes.length}`);
  });
  assert.deepEqual(writes, []);
  // FALSIFIABLE: a grid with different content is replaced, and the observer sees it.
  const changed = await page.evaluate(async () => {
    const g = document.querySelector('.picture-callouts-grid');
    g.__latticeOverlay = 'stale';
    let n = 0;
    const mo = new MutationObserver((rs) => { n += rs.length; });
    mo.observe(document.body, { subtree: true, childList: true });
    await globalThis.__latticePictureCallouts.drawGrids(document);
    n += mo.takeRecords().length;
    mo.disconnect();
    return n;
  });
  assert.ok(changed > 0);
  await page.close();
});
