/**
 * Unit: drawing a slide's picture whole (lib/core/whole-draw.mjs). The draw needs a browser: docs/e2e/export-first-drawing.spec.ts exports every
 * kind of picture in three of them. These hold the parts that decide by text and by count: which addresses are pictures, and when a draw is whole.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../../lib/core/whole-draw.mjs');
const PNG = 'data:image/png;base64,AAAA';

const NEW = 'data:image/png;base64,BBBB';
const { JSDOM } = require('jsdom');
const { window } = new JSDOM('');
const parse = (inside) => new window.DOMParser().parseFromString(`<div xmlns="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink">${inside}</div>`, 'application/xhtml+xml').documentElement;
globalThis.DOMParser = window.DOMParser;

test('picturesUnder finds an address in an attribute, an inline style and a style sheet, and says which may be a mask', async () => {
  const { picturesUnder } = await load();
  const root = parse(
    `<style>.a{background:url("${PNG}1")} @font-face{font-family:x;src:url(${PNG}0)}</style><img src="${PNG}2"/><b style="--logo-mask:url(&quot;${PNG}3&quot;)"/><i style="mask:url(${PNG}4) center"/><svg xmlns="http://www.w3.org/2000/svg"><image xlink:href="${PNG}5"/></svg>`,
  );
  assert.deepEqual(
    picturesUnder(root).filter((p) => p.picture).map((p) => [p.url.slice(-1), p.attr || 'css', p.plain, p.sheet]),
    [['1', 'css', true, true], ['2', 'src', true, false], ['3', 'css', false, false], ['4', 'css', false, false], ['5', 'xlink:href', true, false]],
  );
});

test('picturesUnder reads words as words: a code block that shows a picture, a link to one, a comment in a style', async () => {
  const { picturesUnder } = await load();
  const root = parse(`<pre>&lt;img src="${PNG}"&gt; background:url(${PNG})</pre><a href="${PNG}">x</a><b title="${PNG}" style="/* url(${PNG}) */color:red"/>`);
  assert.deepEqual(picturesUnder(root), []);
});

test('picturesUnder takes a picture served under a generic type, and one whose base64 has line breaks', async () => {
  const { picturesUnder } = await load();
  const found = picturesUnder(parse(`<img src="data:application/octet-stream;base64,AAAA"/><img src="data:image/png;base64,AA&#10;AA"/>`));
  assert.deepEqual(found.map((p) => p.url), ['data:application/octet-stream;base64,AAAA', 'data:image/png;base64,AA\nAA']);
});

test('picturesUnder: in a srcset the address ends before its density', async () => {
  const { picturesUnder } = await load();
  assert.deepEqual(picturesUnder(parse(`<img srcset="${PNG} 0.375x"/>`)).map((p) => p.url), [PNG]);
});

test('rewriteCss keeps the size a drawing had by itself: a density, or a plain swap inside an image-set', async () => {
  const { rewriteCss } = await load();
  const swap = (css) => rewriteCss(css, () => ({ url: NEW, density: 2 }));
  assert.equal(swap(`background:url("${PNG}") top`), `background:image-set(url("${NEW}") 2x) top`);
  assert.equal(swap(`background:image-set(url('${PNG}') 1x)`), `background:image-set(url("${NEW}") 1x)`);
  assert.equal(
    swap(`background:image-set(url('${PNG}${'A'.repeat(400)}') 1x, url('${PNG}') 2x);mask:url('${PNG}')`),
    `background:image-set(url("${NEW}") 1x, url("${NEW}") 2x);mask:image-set(url("${NEW}") 2x)`,
  );
  assert.equal(swap(`--x:url(${PNG})`), `--x:url("${NEW}")`, 'a custom property may end up inside an image-set, which cannot hold another');
  assert.equal(rewriteCss(`mask:url(${PNG})`, () => null), `mask:url(${PNG})`);
});

test('holdingRoot: a drawing with a picture or a font inside it, not a plain drawing or one that only says so', async () => {
  const { holdingRoot } = await load();
  const svg = (inside) => `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'>${inside}</svg>`;
  assert.ok(holdingRoot(svg(`<image href='${PNG}'/>`)));
  assert.ok(holdingRoot(svg(`<image href='data:image/png;base64,AA&#10;AA'/>`)), 'as Inkscape writes one');
  assert.ok(holdingRoot(svg('<style>@font-face{font-family:x;src:url(data:font/woff2;base64,AA)}</style>')));
  assert.equal(holdingRoot(svg('<path d="M0 0"/>'.replaceAll('"', "'"))), null);
  assert.equal(holdingRoot(svg(`<text>${PNG}</text>`)), null);
  assert.equal(holdingRoot(PNG), null);
});

test('keyOf tells two pictures apart that differ in one letter, wherever it is', async () => {
  const { keyOf } = await load();
  const url = `data:image/svg+xml,${'x'.repeat(50000)}`;
  const names = new Set([keyOf(url)]);
  for (let i = 20; i < url.length; i += 997) names.add(keyOf(`${url.slice(0, i)}y${url.slice(i + 1)}`));
  assert.equal(names.size, 1 + Math.ceil((url.length - 20) / 997));
});

test('drawingText reads base64, percent-encoded and unencoded drawings', async () => {
  const { drawingText } = await load();
  const svg = '<svg>é 100%</svg>';
  assert.equal(drawingText(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`), svg);
  assert.equal(drawingText(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`), svg);
  assert.equal(drawingText(`data:image/svg+xml,${svg}`), svg, 'a stray % is left alone');
});

test('stripHeight covers whole device pixels at every scale', async () => {
  const { stripHeight } = await load();
  for (const scale of [1, 2, 3, 0.5, 0.375, 1.5, 0.25]) assert.ok(Number.isInteger(stripHeight(scale) * scale), `scale ${scale}`);
  assert.equal(stripHeight(0.375), 8);
  assert.equal(stripHeight(2), 8, 'a slide and its thumbnail share one image');
  assert.equal(stripHeight(2, 9), 16, 'never less than the rows it holds');
});

// A picture "arrives" after so many draws; the clock is a count.
const run = async ({ arrives, deadlineMs = 1000, onPaint = () => {} }) => {
  const { untilWhole } = await load();
  const log = [];
  let t = 0;
  let paints = 0;
  const state = { late: false };
  const r = await untilWhole({
    check: () => (arrives(paints, state) ? [] : ['a.svg']),
    paint: async () => {
      paints++;
      onPaint(paints, state);
      const canvas = { width: 100, n: paints };
      log.push(canvas);
      return canvas;
    },
    deadlineMs,
    now: () => t,
    wait: async (ms) => void (t += ms),
  });
  return { ...r, log, waited: t };
};

test('untilWhole draws once, with no wait, when everything is there', async () => {
  const r = await run({ arrives: () => true });
  assert.equal(r.log.length, 1);
  assert.equal(r.waited, 0);
  assert.deepEqual(r.missing, []);
});

test('untilWhole draws again until every picture is there, and lets go of the canvases it did not use', async () => {
  const r = await run({ arrives: (paints) => paints >= 3 });
  assert.equal(r.canvas.n, 4, 'the draw that is kept began with everything there');
  assert.deepEqual(r.log.map((c) => c.width), [0, 0, 0, 100]);
  assert.deepEqual(r.missing, []);
});

test('untilWhole does not keep a draw during which the last picture arrived: it is in the strip, not on the slide', async () => {
  const r = await run({ arrives: (_paints, s) => s.late, onPaint: (n, s) => void (s.late = n >= 1) });
  assert.equal(r.canvas.n, 2);
});

test('untilWhole asks how long the pictures still missing are worth', async () => {
  const r = await run({ arrives: () => false, deadlineMs: (missing) => (missing[0] === 'a.svg' ? 30 : 5000) });
  assert.equal(r.waited, 30);
});

test('untilWhole gives up at the deadline, keeps the last draw and names what is missing', async () => {
  const r = await run({ arrives: () => false, deadlineMs: 60 });
  assert.deepEqual(r.missing, ['a.svg']);
  assert.equal(r.canvas.width, 100);
  assert.equal(r.waited, 60);
});
