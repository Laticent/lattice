/**
 * Integration: placing a slide's picture callouts again lands every label where the first pass put it.
 *
 * The exported page re-places on every `resize` (lattice.js `pictureCalloutsScript`), and so do the Studio and the
 * presenter. A pass that measured a label while the last pass's inline width was still set grew each chip by its own
 * padding, 20px a pass, and moved leader labels (the checker's finding on the first build). This renders the demo deck
 * to HTML, lets the page place, then places twice more and compares every label's box.
 *
 * FALSIFIABLE: the same page, with one label's width set by hand before a re-place (what the old pass left behind),
 * must still come back to the first box; and a label moved by hand without a re-place reads as moved, so the
 * comparison bites. Needs Chromium.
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-picture-callouts-'));
const OUT = path.join(tmp, 'deck.html');
let browser;
let page;

/** Every label's box and every list's chosen style, rounded to the tenth of a pixel the placer writes. */
const boxes = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('ol.picture-callouts')].map((ol) => ({
      style: ol.getAttribute('data-style'),
      key: ol.style.getPropertyValue('--picture-callouts-key-x'),
      labels: [...ol.querySelectorAll('li.picture-callout')].map((li) => [li.style.left, li.style.top, li.style.width, li.getAttribute('data-drawn'), li.getAttribute('data-align')].join(' ')),
    })),
  );
const placeAgain = () => page.evaluate(() => globalThis.__latticePictureCallouts.placeAll(document));

before(async () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), DECK, OUT, '--quiet'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  browser = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.goto(`file://${OUT}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.querySelectorAll('ol.picture-callouts[data-placed]').length === document.querySelectorAll('ol.picture-callouts').length);
});

after(async () => {
  await browser?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the demo deck places every list it carries', async () => {
  const first = await boxes();
  assert.ok(first.length >= 4, `lists placed: ${first.length}`);
  assert.ok(first.some((l) => l.style === 'chip') && first.some((l) => l.style === 'leader') && first.some((l) => l.style === 'pin'));
});

test('placing again, twice, changes no label', async () => {
  const first = await boxes();
  assert.ok((await placeAgain()) > 0);
  assert.ok((await placeAgain()) > 0);
  assert.deepEqual(await boxes(), first);
});

test('a width left behind by a pass does not survive the next one', async () => {
  const first = await boxes();
  await page.evaluate(() => {
    for (const li of document.querySelectorAll('ol.picture-callouts li.picture-callout')) {
      li.style.width = `${li.offsetWidth + 20}px`;
      li.setAttribute('data-align', 'end');
    }
  });
  await placeAgain();
  assert.deepEqual(await boxes(), first);
});

test('the comparison bites: a label moved without a re-place reads as moved', async () => {
  const first = await boxes();
  await page.evaluate(() => {
    const li = document.querySelector('ol.picture-callouts li.picture-callout[style]');
    li.style.top = `${parseFloat(li.style.top) + 7}px`;
  });
  assert.notDeepEqual(await boxes(), first);
  await placeAgain();
  assert.deepEqual(await boxes(), first);
});
