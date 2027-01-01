/**
 * The deck logo stands on its tile unless the words say otherwise (real render; HARD RULE #23: a cascade fact, asserted on a real page).
 * engineering/decisions/2027-01-01-logo-tiles.md §6. The page is the command line's HTML, stamped before the browser opens it.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resolveChrome, skipWithoutChrome } = require('../../helpers/chrome');
const puppeteer = require('puppeteer');
const { renderHtml } = require('../../helpers/semantic-render');
const deck = (words) => `---
marp: true
palette: indaco
logo: sample:logo-acme-mark.svg${words ? ` ${words}` : ''}
---

## One

Body.

---

<!-- @meta{class=logo-tile} -->

## Two: a tile on this slide

Body.

---

<!-- @meta{class=logo-bare} -->

## Three: no tile on this slide

Body.
`;

describe('the deck logo stands on its tile unless the words say otherwise (real render)', () => {
  const chrome = resolveChrome();
  if (!chrome) {
    test('needs Chromium', { skip: skipWithoutChrome(chrome) }, () => assert.fail('no Chromium on this runner: install it (test/helpers/chrome.js)'));
    return;
  }
  let browser;
  before(async () => {
    browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox'] });
  });
  after(async () => {
    await browser?.close();
  });

  /** Per slide: whether the logo has a ground, whether it is drawn at full strength (the img's own `opacity` and `filter`
   *  act on its ground too). */
  async function tiles(words, key) {
    const html = renderHtml(deck(words), { key });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`file://${html}`, { waitUntil: 'load' });
    const out = await page.evaluate(() =>
      [...document.querySelectorAll('section')].map((s) => {
        const img = s.querySelector(':scope > img.deck-logo');
        const cs = getComputedStyle(img);
        const box = img.getBoundingClientRect();
        return { tile: cs.backgroundColor !== 'rgba(0, 0, 0, 0)', solid: cs.opacity === '1' && cs.filter === 'none', high: Math.round(box.height), hidden: cs.visibility !== 'visible' };
      }),
    );
    await page.close();
    return out;
  }
  const has = async (words, key) => (await tiles(words, key)).map((p) => p.tile);

  test('with nothing but the file, every slide has the tile, and one slide can drop it', async () => {
    assert.deepEqual(await has('', 'logo-tile-default'), [true, true, false]);
  });

  for (const words of ['bare', 'accent', 'brand']) {
    test(`${words}: no tile, and one slide can have it`, async () => {
      assert.deepEqual(await has(words, `logo-tile-off-${words}`), [false, true, false]);
    });
  }

  // The tile is the img's own background, so the watermark's fade and a tint's filter must not touch it.
  for (const words of ['tile', 'accent tile', 'accent-ink tile', 'brand tile']) {
    test(`${words}: the tile is solid, not faded or flooded, and as high as the size word says`, async () => {
      const rows = await tiles(words, `logo-tile-solid-${words.replace(/\s+/g, '-')}`);
      for (const r of rows.slice(0, 2)) assert.deepEqual(r, { tile: true, solid: true, high: 46, hidden: false }, words);
    });
  }
});
