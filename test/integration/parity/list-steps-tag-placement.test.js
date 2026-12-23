/**
 * list-steps' step tag sits in the card's corner natively (2026-12-07), and every boxed placement
 * word still moves it. Rendered, because the defect this guards is a specificity contest that a
 * CSS-text assertion cannot see: the native corner rule once counted (0,4,4) — a bare
 * `:not(.capsule:not(…))` — and beat the (0,3,4) foot / notch / band rules, so `card-tag-foot`
 * stretched the tag down the whole card (top:0 AND bottom:0), `notch` lost its inset and `band`
 * kept the corner radius. lib/base/base.card-tag.css, engineering/decisions/2026-09-27-card-tag-register.md §9.
 *
 * Needs Chromium (renders the deck, reads each tag's computed box).
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resolveChrome, skipWithoutChrome } = require('../../helpers/chrome');
const puppeteer = require('puppeteer');
const { renderHtml } = require('../../helpers/semantic-render');

const STEPS = '1. One\n   - First step body.\n2. Two\n   - Second step body.\n3. Three\n   - Third step body.';
const CASES = ['', 'card-tag-foot', 'card-tag-notch', 'card-tag-band', 'card-tag-inline', 'capsule', 'capsule card-tag-foot', 'no-step', 'no-step card-tag-foot'];
const DECK = `---\nmarp: true\npalette: indaco\n---\n\n${CASES.map((c) => `<!-- @meta{layout=list-steps${c ? `, class=${c}` : ''}} -->\n\n## Case ${c || 'native'}.\n\n${STEPS}`).join('\n\n---\n\n')}\n`;

describe('list-steps: the native corner tag yields to every placement word', () => {
  const chrome = resolveChrome();
  let browser;
  let tags;

  if (!chrome) {
    test('needs Chromium', { skip: skipWithoutChrome(chrome) }, () => assert.fail('no Chromium on this runner: install it (test/helpers/chrome.js)'));
    return;
  }
  process.env.CHROME_PATH = chrome;

  before(async () => {
    browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
    const html = renderHtml(DECK, { key: 'list-steps-tag-placement', timeout: 240000 });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`file://${html}`, { waitUntil: 'networkidle0' });
    tags = await page.$$eval('section.list-steps', (secs) => secs.map((s) => {
      const li = s.querySelector(':scope > .cell-stage > ol > li');
      const cs = getComputedStyle(li, '::before');
      const lh = parseFloat(getComputedStyle(li, '::before').fontSize);
      return { content: cs.content, padTop: parseFloat(getComputedStyle(li).paddingTop), padBottom: parseFloat(getComputedStyle(li).paddingBottom), position: cs.position, top: cs.top, bottom: cs.bottom, left: cs.left, height: parseFloat(cs.height), fs: lh, radius: cs.borderTopRightRadius, liH: li.getBoundingClientRect().height };
    }));
    await page.close();
  });
  after(async () => {
    if (browser) await browser.close();
  });

  const at = (c) => tags[CASES.indexOf(c)];
  // A one-line tag is a few font-sizes tall at most; a stretched one runs most of the card.
  const oneLine = (t) => t.height < t.fs * 3 && t.height < t.liH / 3;

  test('native: a one-line tag flush in the top-left corner', () => {
    const t = at('');
    assert.equal(t.position, 'absolute');
    assert.equal(t.top, '0px');
    assert.equal(t.left, '0px');
    assert.ok(oneLine(t), `tag is ${t.height}px tall in a ${t.liH}px card`);
  });

  for (const c of ['card-tag-foot', 'capsule card-tag-foot']) {
    test(`${c}: the tag moves to the bottom and stays one line tall`, () => {
      const t = at(c);
      assert.equal(t.position, 'absolute');
      assert.equal(t.bottom, '0px');
      assert.notEqual(t.top, '0px', 'top:0 with bottom:0 stretches the tag down the whole card');
      assert.ok(oneLine(t), `tag is ${t.height}px tall in a ${t.liH}px card`);
    });
  }

  test('card-tag-notch: the tab is inset from the corner', () => {
    assert.notEqual(at('card-tag-notch').left, '0px');
  });

  test('card-tag-band: both top corners round, as a band', () => {
    assert.notEqual(at('card-tag-band').radius, '0px');
  });

  for (const c of ['no-step', 'no-step card-tag-foot']) {
    test(`${c}: no tag, and the card reserves no room for one`, () => {
      const t = at(c);
      assert.equal(t.content, 'none');
      assert.equal(t.padTop, t.padBottom, `padding ${t.padTop}/${t.padBottom}: a placement reserve survived`);
      assert.ok(t.padTop < at('').padTop, 'the card sheds the corner tag reserve');
    });
  }

  test('card-tag-inline and plain capsule keep their in-flow label', () => {
    assert.equal(at('card-tag-inline').position, 'static');
    assert.equal(at('capsule').position, 'static');
  });
});
