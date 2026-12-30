/**
 * Unit: drawing a slide's picture whole (lib/core/whole-draw.mjs). The draw needs a browser: docs/e2e/export-first-drawing.spec.ts exports every
 * kind of picture in three of them. These hold the parts that decide by text and by count: which addresses are found, and when a draw is whole.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../../lib/core/whole-draw.mjs');
const PNG = 'data:image/png;base64,AAAA';

test('dataPictures finds an address in an attribute, in a style attribute and in a style sheet', async () => {
  const { dataPictures } = await load();
  const text = `<style>.a{background:url("${PNG}1")}</style><img src="${PNG}2"/><b style="--logo-mask:url(&quot;${PNG}3&quot;)"/><i style="mask:url(${PNG}4) center"/><image xlink:href="${PNG}5"/>`;
  assert.deepEqual(
    dataPictures(text).map((p) => [p.url.slice(-1), p.attr || 'url', text.slice(p.fn, p.fn + 3)]),
    [['1', 'url', 'url'], ['2', 'src', 'src'], ['3', 'url', 'url'], ['4', 'url', 'url'], ['5', 'xlink:href', 'xli']],
  );
});

test('dataPictures reads a drawing written out with spaces and quotes as ONE address, and nothing inside it', async () => {
  const { dataPictures, holdsMore, drawingText } = await load();
  const drawing = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><image href='${PNG}'/></svg>`;
  const xml = drawing.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const found = dataPictures(`<b style="mask:url(&quot;${xml}&quot;)"/>`);
  assert.equal(found.length, 1);
  assert.equal(found[0].url, drawing);
  assert.ok(holdsMore(drawingText(found[0].url)));
});

test('dataPictures passes over words that only look like an address, without stalling', async () => {
  const { dataPictures } = await load();
  assert.deepEqual(dataPictures(`<p>Write data:image/png;base64, before it.</p>${'data:image/'.repeat(5000)}`), []);
});

test('dataPictures: in a srcset the address ends before its density', async () => {
  const { dataPictures } = await load();
  assert.deepEqual(dataPictures(`<img srcset="${PNG} 0.375x"/>`).map((p) => p.url), [PNG]);
});

test('rewrite keeps the size a drawing had by itself: a density on an <img>, a background and inside an image-set, a plain swap elsewhere', async () => {
  const { dataPictures, rewrite } = await load();
  const NEW = 'data:image/png;base64,BBBB';
  const swap = (t) => rewrite(t, dataPictures(t), () => ({ url: NEW, density: 2 }));
  assert.equal(swap(`<img src="${PNG}" alt="a"/>`), `<img srcset="${NEW} 2x" alt="a"/>`);
  assert.equal(swap(`<b style="background:url(&quot;${PNG}&quot;) top"/>`), `<b style="background:image-set(url(&quot;${NEW}&quot;) 2x) top"/>`);
  assert.equal(swap(`<b style="background:image-set(url('${PNG}') 1x)"/>`), `<b style="background:image-set(url('${NEW}') 1x)"/>`);
  assert.equal(
    swap(`<b style="background:image-set(url('${PNG}${'A'.repeat(400)}') 1x, url('${PNG}') 2x);mask:url('${PNG}')"/>`),
    `<b style="background:image-set(url('${NEW}') 1x, url('${NEW}') 2x);mask:image-set(url('${NEW}') 2x)"/>`,
  );
  assert.equal(swap(`<image href="${PNG}"/><image href="${PNG}"/>`), `<image href="${NEW}"/><image href="${NEW}"/>`);
  assert.equal(rewrite(`<img src="${PNG}"/>`, dataPictures(`<img src="${PNG}"/>`), () => null), `<img src="${PNG}"/>`);
});

test('holdsMore: a picture or a font inside a drawing, not a plain drawing', async () => {
  const { holdsMore } = await load();
  assert.ok(holdsMore(`<svg><image href="${PNG}"/></svg>`));
  assert.ok(holdsMore('<svg><style>@font-face{src:url(data:font/woff2;base64,AA)}</style></svg>'));
  assert.ok(!holdsMore('<svg><path d="M0 0"/></svg>'));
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
  assert.equal(stripHeight(2, 3), 3, 'never less than the rows it holds');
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

test('untilWhole gives up at the deadline, keeps the last draw and names what is missing', async () => {
  const r = await run({ arrives: () => false, deadlineMs: 60 });
  assert.deepEqual(r.missing, ['a.svg']);
  assert.equal(r.canvas.width, 100);
  assert.equal(r.waited, 60);
});
