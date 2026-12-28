/**
 * Integration: an <svg> inside a scaled HTML box is read the same in every browser (#4665), by each reader that turns SVG units
 * into screen pixels: the shared PDF writer (lib/core/pdf-compose/read-slide.mjs), its invisible text layer
 * (docs/…/export/pdf-text-extract.js), Calco's SVG pictures (docs/src/lib/calco/reader.ts) and the chart reveal's taps and
 * shadow (lib/runtime/chart-reveal/model.mjs).
 *
 * A flowchart or state chart is fitted to its slide by a CSS `scale()` on the box around its <svg>, and a whole slide is scaled
 * to a phone's screen the same way. Safari leaves that scale out of `getScreenCTM()`. Each case reads one page twice, with
 * Chromium's own matrix and with a matrix that loses the scale as Safari's does, and expects the same answer.
 *
 * FALSIFIABLE: with `screenMatrix` (lib/core/svg-screen-matrix.mjs) returning `el.getScreenCTM()`, every case fails but
 * the missing name, the rotated box and Chromium's own matrix. Several of the deck CSS cases also fail
 * when the helper trusts test boxes that the page's CSS undid or hid, and the
 * inline case when it counts a scale the browser never draws. Needs Chromium (CHROME_PATH).
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer');
const calco = require('@laticent/calco');
const { resolveChrome } = require('../../../tools/lib/resolve-chrome');
const { CSS_READER, withCssReader } = require('../../helpers/calco-css-reader.js');
const { likeSafari } = require('../../helpers/safari-svg-matrix.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const ENTRY = `export { readSlide } from './lib/core/pdf-compose/read-slide.mjs';
export { collectSlideTextRuns } from './docs/src/components/studio/export/pdf-text-extract.js';
export { nearestMark, emphasize } from './lib/runtime/chart-reveal/model.mjs';
export { screenMatrix } from './lib/core/svg-screen-matrix.mjs';`;

let browser;
let bundle;
before(async () => {
  const out = require('esbuild').buildSync({ stdin: { contents: ENTRY, resolveDir: ROOT }, bundle: true, format: 'iife', globalName: 'Readers', platform: 'browser', write: false, logLevel: 'silent' });
  bundle = out.outputFiles[0].text;
  browser = await puppeteer.launch({ executablePath: resolveChrome?.() || process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); });

/** Run `fn(arg)` in a page holding `html`, with Chromium's matrix or Safari's; numbers come back to a thousandth of a pixel. */
async function inPage(html, safari, fn, arg) {
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1280, height: 720 });
    await page.setContent(html);
    if (safari) await page.evaluate(likeSafari);
    await page.addScriptTag({ content: bundle });
    const got = await fn(page, arg);
    return JSON.parse(JSON.stringify(got), (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));
  } finally {
    await page.close();
  }
}
async function sameInBoth(html, fn, arg) {
  const chrome = await inPage(html, false, fn, arg);
  assert.deepEqual(await inPage(html, true, fn, arg), chrome);
  return chrome;
}

const SLIDE = ({ box = 1.25, own = 1, body = 1, fit = '', svg = 'width="400" height="200" viewBox="0 0 800 400"', css = '' } = {}) => `<!doctype html><meta charset="utf-8">
<style>body{margin:0;transform-origin:0 0;transform:scale(${body})}section{width:1280px;height:720px;position:relative;background:#fff}
.fit{position:absolute;left:50%;top:50%;width:400px;height:200px;transform:translate(-50%,-50%) scale(${box});${fit}}</style>
<section><div class="fit"><svg style="transform:scale(${own});${css}" ${svg} xmlns="http://www.w3.org/2000/svg">
<defs><clipPath id="c"><rect x="0" y="0" width="300" height="300"/></clipPath></defs>
<rect x="40" y="60" width="200" height="80" fill="#824100"/>
<g transform="translate(300 50) scale(2)" clip-path="url(#c)"><path d="M0 0H60V40Z" fill="#205030"/></g>
<svg x="500" y="200" width="200" height="100"><circle cx="50" cy="50" r="40" fill="#102040"/></svg>
<text x="60" y="110" font-size="30" font-family="sans-serif" fill="#fff">Draft</text></svg></div></section>`;

const readPdf = (page) => page.evaluate(() => {
  const section = document.querySelector('section');
  const { shapes, words } = globalThis.Readers.readSlide(section);
  const layer = globalThis.Readers.collectSlideTextRuns(section);
  return JSON.parse(JSON.stringify({ shapes, words, layer }, (_k, v) => (v instanceof Element ? undefined : v)));
});

describe('a PDF', () => {
  for (const [name, opts] of [
    ['drawn larger by the box around it', { box: 1.25 }],
    ['drawn smaller by the box around it', { box: 0.8 }],
    ['scaled by its own style', { box: 1, own: 1.5 }],
    ['on a page that is itself scaled to half', { body: 0.5 }],
    ['whose viewBox does not start at 0,0', { svg: 'width="400" height="200" viewBox="-50 -20 800 400"' }],
    ['narrower than its box', { svg: 'width="400" height="200" viewBox="0 0 400 400"' }],
    ['scaled by the CSS `scale` property', { box: 1, fit: 'scale:1.25;' }],
    ['with padding', { css: 'padding:10px 20px' }],
  ]) {
    test(`draws a chart ${name} the same with Safari's matrix`, async () => {
      const chrome = await sameInBoth(SLIDE(opts), readPdf);
      assert.ok(chrome.shapes.length >= 2 && chrome.words.length === 1 && chrome.layer.length === 1, 'the shapes and the label are read');
    });
  }
});

test('a PowerPoint SVG picture in a scaled box is written the same with Safari\'s matrix', async () => {
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0}section{width:1280px;height:720px;position:relative;background:#fff}
.fit{position:absolute;left:200px;top:100px;transform-origin:0 0;transform:scale(0.7)}</style>
<section><div class="fit"><svg width="80" height="80" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><rect x="3" y="4" width="18" height="9" fill="#824100" fill-opacity="0.5"/><circle cx="12" cy="17" r="4" fill="#205030"/></svg></div></section>`;
  const chrome = await sameInBoth(html, async (page) => {
    await withCssReader(page);
    await page.evaluate(() => { globalThis.placeSvg = globalThis.Readers.screenMatrix; });
    const { shapes } = await (await page.$('section')).evaluate(calco.readSlide, { css: CSS_READER, svgMatrix: 'placeSvg', shapes: true, sprites: true });
    return shapes;
  });
  assert.equal(chrome.filter((s) => s.svg).length, 1, 'the drawing is written as SVG');
});

test('Calco says so when the page has no function of the name it was given', async () => {
  await assert.rejects(inPage('<section><svg width="20" height="20"><rect width="9" height="9" fill="red"/><rect x="9" y="9" width="9" height="9" fill="blue" fill-opacity=".5"/></svg></section>', false, async (page) => {
    await withCssReader(page);
    return (await page.$('section')).evaluate(calco.readSlide, { css: CSS_READER, svgMatrix: 'missing', shapes: true, sprites: true });
  }), /no missing to place an SVG with/);
});

// A slope chart's thin lines on a slide scaled to a phone: a finger 6 px below the first line, 60 px above the second.
const PHONE = `<!doctype html><meta charset="utf-8"><style>body{margin:0}section{width:1280px;height:720px;position:relative;transform-origin:0 0;transform:scale(0.3)}
svg{position:absolute;left:100px;top:100px}</style>
<section><svg class="slope-svg" width="1000" height="500" viewBox="0 0 500 250"><path data-mark="0" d="M0 50H500" stroke="#000" fill="none"/><path data-mark="1" d="M0 160H500" stroke="#000" fill="none"/></svg></section>`;

test('a tap near a thin chart line on a phone picks that line with Safari\'s matrix', async () => {
  const chrome = await sameInBoth(PHONE, (page) => page.evaluate(() => {
    const svg = document.querySelector('svg');
    const r = svg.querySelector('[data-mark="0"]').getBoundingClientRect();
    return [0.2, 0.5, 0.9].map((t) => globalThis.Readers.nearestMark(svg, r.left + r.width * t, r.top + 6, 14));
  }));
  assert.deepEqual(chrome, [0, 0, 0]);
});

test('the lifted mark\'s shadow is the same size with Safari\'s matrix', async () => {
  const chrome = await sameInBoth(PHONE, (page) => page.evaluate(() => {
    const svg = document.querySelector('svg');
    globalThis.Readers.emphasize(svg, 0);
    return svg.querySelector('[data-mark="0"]').style.filter;
  }));
  assert.match(chrome, /0px 0\.5px 0\.75px/);
});

test('a rotated or unevenly scaled box keeps the browser\'s own matrix', async () => {
  for (const t of ['rotate(10deg)', 'scale(2, 1)']) {
    const same = await inPage(`<div style="transform:${t}"><svg width="100" height="100"><rect width="9" height="9"/></svg></div>`, true, (page) => page.evaluate(() => {
      const el = document.querySelector('rect');
      const [a, b] = [globalThis.Readers.screenMatrix(el), el.getScreenCTM()];
      return ['a', 'b', 'c', 'd', 'e', 'f'].every((k) => a[k] === b[k]);
    }));
    assert.equal(same, true, t);
  }
});

// The page's CSS reaches the boxes the helper asks the browser with. A deck rule that undoes their scale, or hides them, must not
// make Chromium look like Safari, nor Safari like Chromium.
for (const [what, css] of [['undoes every scale on a div', 'div{transform:none!important}'], ['hides every div in the body', 'body>div{display:none!important}'], ['sizes every svg', 'svg{width:7px!important;transform:none!important}'],
  ['undoes every scale on a div from a layer', '@layer a{div{transform:none!important}}'], ['scales every element again', '*{scale:2}'], ['zooms the page', 'html{zoom:1.5}body{zoom:0.5}']]) {
  test(`deck CSS that ${what} does not fool the browser check`, async () => {
    const html = `<!doctype html><style>body{margin:0}${css}</style><section><figure style="margin:0;transform-origin:0 0;transform:scale(1.5)"><svg width="100" height="100" viewBox="0 0 50 50"><rect x="5" y="5" width="20" height="20"/></svg></figure></section>`;
    const read = (page) => page.evaluate(() => {
      const el = document.querySelector('rect');
      const m = globalThis.Readers.screenMatrix(el);
      const r = el.getBoundingClientRect();
      return { said: [m.a * 20, m.e + m.a * 5, m.f + m.d * 5], drawn: [r.width, r.left, r.top] };
    });
    for (const safari of [false, true]) {
      const { said, drawn } = await inPage(html, safari, read);
      assert.deepEqual(said, drawn, safari ? 'with Safari\'s matrix' : 'with Chromium\'s own matrix');
    }
  });
}

test('a scale on an inline element, which browsers do not draw, is not counted', async () => {
  for (const css of ['transform:scale(1.5)', 'transform:scale(1.5);display:inline-block']) {
    const read = (page) => page.evaluate(() => {
      const el = document.querySelector('rect');
      return [globalThis.Readers.screenMatrix(el).a * 20, el.getBoundingClientRect().width];
    });
    const [said, drawn] = await sameInBoth(`<section><span style="${css}"><svg width="100" height="100"><rect width="20" height="20"/></svg></span></section>`, read);
    assert.equal(said, drawn);
    assert.equal(drawn, css.includes('inline-block') ? 30 : 20);
  }
});

test('a page that was hidden when first asked is asked again once it shows', async () => {
  for (const safari of [false, true]) {
    const [said, drawn] = await inPage('<body style="display:none"><section style="transform:scale(1.5)"><svg width="100" height="100"><rect width="20" height="20"/></svg></section>', safari, (page) => page.evaluate(() => {
      const el = document.querySelector('rect');
      globalThis.Readers.screenMatrix(el);
      document.body.style.display = 'block';
      return [globalThis.Readers.screenMatrix(el).a * 20, el.getBoundingClientRect().width];
    }));
    assert.equal(said, drawn);
  }
});

test('Chromium\'s own matrix comes back untouched', async () => {
  const [got, own] = await inPage(SLIDE(), false, (page) => page.evaluate(() => {
    const el = document.querySelector('circle');
    return [globalThis.Readers.screenMatrix(el), el.getScreenCTM()].map((m) => ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => m[k]));
  }));
  assert.deepEqual(got, own);
});
