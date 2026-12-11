/**
 * Integration: placing a slide's picture callouts again lands every label where the first pass put it.
 *
 * The exported page re-places on `resize` (lattice.js `pictureCalloutsScript`), and so do the Studio and the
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
const { PICTURE_CALLOUTS_FLUSHES_SRC } = require('../../helpers/picture-callouts-flushes.js');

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

/** Layout flushes for one way of placing: `all`, `one` or `each` (test/helpers/picture-callouts-flushes.js). */
const flushesOf = (how) => page.evaluate(`(${PICTURE_CALLOUTS_FLUSHES_SRC})(${JSON.stringify(how)})`);

test('one pass lays the page out 3 times, however many lists it carries', async () => {
  const lists = await page.evaluate(() => document.querySelectorAll('ol.picture-callouts').length);
  const all = await flushesOf('all');
  const one = await flushesOf('one');
  // The first measure, the chip measure, the key measure: a pass that has no chip or no pin skips its flush.
  assert.ok(all <= 3, `placeAll over ${lists} lists flushed layout ${all} times`);
  assert.ok(one <= 3, `placeList flushed layout ${one} times`);
  // FALSIFIABLE: the same lists placed one at a time, as the first build did, flush once per list at least.
  const each = await flushesOf('each');
  assert.ok(each >= lists, `one list at a time flushed ${each} times over ${lists} lists`);
  assert.ok(each > all, `one at a time (${each}) must cost more than one pass (${all})`);
});

test('a resize the reader makes places from an animation frame; one the page dispatches places at once', async () => {
  const first = await boxes();
  // Record, for each pass, whether it ran inside a `resize` dispatch (window.event is that event) or from a frame.
  await page.evaluate(() => {
    const P = globalThis.__latticePictureCallouts;
    P.__orig = P.placeAll;
    P.__runs = [];
    P.placeAll = function (...a) { P.__runs.push(window.event ? `in ${window.event.type}` : 'in a frame'); return P.__orig.apply(this, a); };
  });
  const runs = () => page.evaluate(() => globalThis.__latticePictureCallouts.__runs.splice(0));
  // A synthetic event is not trusted: the PDF capture's dispatch (lattice.js equalizeCardTagsInPage) is placed before it returns.
  const sync = await page.evaluate(() => { dispatchEvent(new Event('resize')); return globalThis.__latticePictureCallouts.__runs.length; });
  assert.equal(sync, 1);
  assert.deepEqual(await runs(), ['in resize']);
  // FALSIFIABLE: the first build placed inside the reader's resize event; now it waits for the frame.
  const vp = page.viewport();
  await page.setViewport({ ...vp, width: vp.width - 40 });
  await page.waitForFunction(() => globalThis.__latticePictureCallouts.__runs.length > 0);
  await page.setViewport(vp);
  await page.waitForFunction(() => globalThis.__latticePictureCallouts.__runs.length > 1);
  await page.evaluate(() => new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d))));
  const native = await runs();
  await page.evaluate(() => { const P = globalThis.__latticePictureCallouts; P.placeAll = P.__orig; });
  assert.ok(native.length >= 2 && native.every((r) => r === 'in a frame'), `passes: ${native.join(', ')}`);
  assert.deepEqual(await boxes(), first);
});

test('a pass over a panel with no box leaves its labels as the last pass set them', async () => {
  const first = await boxes();
  const kept = await page.evaluate(() => {
    const panel = document.querySelector('ol.picture-callouts').closest('section').querySelector(':scope > .lattice-bg');
    panel.dataset.was = panel.getAttribute('style') || '';
    panel.style.setProperty('width', '0px', 'important');
    panel.style.setProperty('padding', '0px', 'important');
    panel.style.setProperty('border-width', '0px', 'important');
    const ol = document.querySelector('ol.picture-callouts');
    // Attributes as a sorted set: a restored attribute comes back at the end of the element's list.
    const attrs = (el) => [el, ...el.children].map((n) => n.getAttributeNames().sort().map((a) => `${a}=${n.getAttribute(a)}`).join('|')).join('\n');
    const before = attrs(ol);
    globalThis.__latticePictureCallouts.placeAll(document);
    const after = attrs(ol);
    panel.setAttribute('style', panel.dataset.was);
    delete panel.dataset.was;
    return { same: before === after, placing: ol.hasAttribute('data-placing') };
  });
  assert.deepEqual(kept, { same: true, placing: false });
  await placeAgain();
  assert.deepEqual(await boxes(), first);
});

test('a list that throws is left as it was; every other list still places, and the error surfaces', async () => {
  const first = await boxes();
  const r = await page.evaluate(() => {
    const lists = [...document.querySelectorAll('ol.picture-callouts')];
    const sec = lists[1].closest('section');
    const attrs = (el) => [el, ...el.children].map((n) => n.getAttributeNames().sort().map((a) => `${a}=${n.getAttribute(a)}`).join('|')).join('\n');
    const before = attrs(lists[1]);
    // The placer's rest-of-page lists must not be stranded hidden: clear them so a placement shows.
    for (const l of lists) if (l !== lists[1]) l.removeAttribute('data-placed');
    sec.getBoundingClientRect = () => { throw new Error('probe'); };
    let thrown = null;
    try {
      globalThis.__latticePictureCallouts.placeAll(document);
    } catch (e) {
      thrown = e.message;
    }
    delete sec.getBoundingClientRect;
    return {
      thrown,
      broken: attrs(lists[1]) === before,
      others: lists.filter((l) => l !== lists[1]).map((l) => l.hasAttribute('data-placed') && !l.hasAttribute('data-placing')),
    };
  });
  assert.equal(r.thrown, 'probe');
  assert.equal(r.broken, true);
  assert.ok(r.others.every(Boolean), JSON.stringify(r.others));
  await placeAgain();
  assert.deepEqual(await boxes(), first);
});
