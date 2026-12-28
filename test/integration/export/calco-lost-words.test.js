/**
 * Integration: an editable export never loses a word (#4698).
 *
 * `readSlide` with `hide` takes a word out of the slide's picture because the file carries it as text. A word that is hidden
 * and not in the file is nowhere at all: Safari on an iPhone did that to the first word of every line of code, because its
 * box list starts with an empty box after a line break. So the test counts: every word hidden from the picture is in the
 * file. It reads the whole layout gallery, once as Chromium reports the boxes and once with Safari's empty first box.
 *
 * Slow tier: one CLI render and one Chromium launch.
 */
const { test, describe, before, after } = require('node:test');
const { CSS_READER, withCssReader } = require('../../helpers/calco-css-reader.js');
const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer');
const { readSlide, restoreSlide } = require('@laticent/calco');
const { trackPageWork } = require('../../helpers/page-settle');
const { ROOT, runEmulator } = require('../../helpers/render');

/** A range that starts after a line break gets an empty box first, at the end of the line above, as Safari on an iPhone seems to give it. */
const safariBoxes = () => {
  const drawn = Range.prototype.getClientRects;
  window.__emptyFirst = 0;
  Range.prototype.getClientRects = function () {
    const boxes = Array.from(drawn.call(this));
    const text = this.startContainer.nodeType === 3 ? this.startContainer.nodeValue : '';
    if (!boxes.length || text[this.startOffset - 1] !== '\n') return boxes;
    window.__emptyFirst++;
    return [new DOMRect(boxes[0].right + 40, boxes[0].top - boxes[0].height, 0, boxes[0].height), ...boxes];
  };
};

/** The text drawn transparent since the last call: what the reader hid, whichever of its two ways it took. */
const newlyClear = (slide) => {
  const clear = (n) => /^rgba\(.*, 0\)$/.test(getComputedStyle(n.parentElement).webkitTextFillColor);
  const texts = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  const out = [];
  while (texts.nextNode()) if (/\S/.test(texts.currentNode.nodeValue) && clear(texts.currentNode)) out.push(texts.currentNode);
  // Text the deck itself draws transparent was never the reader's to hide.
  const own = window.__ownClear;
  window.__ownClear = new Set(out);
  return own ? out.filter((n) => !own.has(n)).map((n) => n.nodeValue) : [];
};

/**
 * The hidden text the file does not hold, as a word per piece: every hidden character has to be in a text box, counting
 * repeats. Characters and not words, because one word drawn in three colors is three text nodes. Lower case, because a
 * `text-transform` is in the file and not in the text node.
 */
const lostWords = (slides) =>
  slides.flatMap(({ hidden, filed }, i) => {
    const left = new Map();
    for (const c of filed.join('').toLowerCase()) left.set(c, (left.get(c) || 0) + 1);
    const words = hidden.flatMap((t) => t.toLowerCase().split(/\s+/)).filter(Boolean);
    return words.filter((w) => [...w].filter((c) => left.set(c, (left.get(c) || 0) - 1).get(c) < 0).length > 0).map((w) => `slide ${i + 1}: ${w}`);
  });

describe('calco: every word hidden from the picture is in the file', () => {
  let browser;
  let html;
  before(async () => {
    html = runEmulator(path.join(ROOT, 'test/integration/baseline-decks/gallery.md')).replace(/\.pdf$/, '.html');
    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  });
  after(async () => {
    await browser?.close();
  });

  const read = async (stub) => {
    const page = await withCssReader(await browser.newPage());
    const settled = await trackPageWork(page);
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`file://${html}`, { waitUntil: 'load' });
    await settled();
    if (stub) await page.evaluate(stub);
    const slides = [];
    for (const slide of await page.$$('section[data-feybon-slide]')) {
      await slide.evaluate(newlyClear);
      const res = await slide.evaluate(readSlide, { css: CSS_READER, hide: true });
      slides.push({ hidden: await slide.evaluate(newlyClear), wrapped: await slide.evaluate((el) => el.querySelectorAll('calco-hide').length), filed: res.frames.map((f) => f.lines.map((l) => l.map((r) => r.text).join('')).join('\n')) });
      await slide.evaluate(restoreSlide);
      await page.evaluate(() => { window.__ownClear = null; });
    }
    const emptyFirst = await page.evaluate(() => window.__emptyFirst);
    await page.close();
    return { slides, emptyFirst };
  };

  test('in Chromium, and with the empty first box of Safari on an iPhone', { timeout: 240000 }, async () => {
    const plain = await read();
    assert.ok(plain.slides.length >= 40 && plain.slides.flatMap((s) => s.hidden).join(' ').split(/\s+/).length > 1000, 'the gallery was read');
    assert.deepEqual(lostWords(plain.slides), []);

    const safari = await read(safariBoxes);
    assert.ok(safari.emptyFirst > 0, 'the made-up box was seen');
    assert.deepEqual(lostWords(safari.slides), []);
    // The same words hidden, the same way, and the same text boxes: a block left in the picture would keep its words and lose the editing.
    assert.deepEqual(safari.slides, plain.slides);
  });
});
