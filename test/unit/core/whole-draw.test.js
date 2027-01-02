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

test('holdingRoot: a drawing with a picture inside it, not a plain one, one with only a font, or one that only says so', async () => {
  const { holdingRoot } = await load();
  const svg = (inside) => `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'>${inside}</svg>`;
  assert.ok(holdingRoot(svg(`<image href='${PNG}'/>`)));
  assert.ok(holdingRoot(svg(`<image href='data:image/png;base64,AA&%2310;AA'/>`)), 'as Inkscape writes one');
  assert.equal(holdingRoot(svg('<style>@font-face{font-family:x;src:url(data:font/woff2;base64,AA)}</style>')), null);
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

// One row of pixels, and one picture's pixel in it. The numbers are red, green, blue and how solid it is.
const row = (...pixels) => ({ width: pixels.length, height: 1, data: pixels.flat() });
const WHITE = [255, 255, 255, 255];
const NONE = [0, 0, 0, 0];

test('tellingPixel finds the pixel a picture changes most, by even one level, and none for one that changes nothing', async () => {
  const { tellingPixel } = await load();
  const bare = row(WHITE, WHITE, WHITE);
  assert.equal(tellingPixel(row(WHITE, [254, 255, 255, 255], WHITE), bare, bare, false).x, 1);
  assert.equal(tellingPixel(row(WHITE, [0, 0, 0, 255], [90, 0, 0, 255]), bare, bare, false).x, 1, 'the largest change');
  assert.equal(tellingPixel(row(NONE, [0, 0, 0, 1], NONE), row(NONE, NONE, NONE), row(NONE, NONE, NONE), true).x, 1, 'a mask is told by how solid it is');
  assert.equal(tellingPixel(bare, bare, bare, false), null, 'white on white: nothing to lose');
});

test('tellingPixel takes a pixel no other picture touches first, and else one that differs clearly', async () => {
  const { tellingPixel } = await load();
  const RED = [200, 0, 0, 255];
  const both = row([0, 0, 200, 255], [250, 250, 250, 255]);
  const alone = tellingPixel(both, row(RED, WHITE), row(WHITE, WHITE), false);
  assert.deepEqual([alone.x, alone.alone], [1, true]);
  const shared = tellingPixel(row([0, 0, 200, 255]), row(RED), row(WHITE), false);
  assert.deepEqual([shared.x, shared.alone], [0, false]);
  assert.equal(tellingPixel(row([203, 0, 0, 255]), row(RED), row(WHITE), false), null, 'too close to tell the two pictures apart');
});

test('tellingPixel takes a pixel whose neighbors change too, not a stronger one on an edge', async () => {
  const { tellingPixel } = await load();
  const bare = row(...Array(7).fill(WHITE));
  const full = row([0, 0, 0, 255], WHITE, WHITE, [60, 60, 60, 255], [60, 60, 60, 255], [60, 60, 60, 255], WHITE);
  assert.equal(tellingPixel(full, bare, bare, false).x, 4);
});

test('inMarkup: an address cannot end the attribute or the url() it stands in, nor hold a character SVG refuses', async () => {
  const { inMarkup } = await load();
  assert.equal(inMarkup(`data:image/svg+xml,<a b='c' d="e">\u0001&amp;(\\`), 'data:image/svg+xml,%3ca%20b=%27c%27%20d=%22e%22%3e%01&amp;amp;%28%5c');
  assert.equal(inMarkup('data:image/png;base64,AA\r\nBB'), 'data:image/png;base64,AABB'); // as a browser reads the slide's own: another address is another picture
});

test('nextFrame comes in a tab that gets no frames', async (t) => {
  const { nextFrame } = await load();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.requestAnimationFrame = () => {};
  let came = false;
  const next = nextFrame().then(() => (came = true));
  t.mock.timers.tick(50);
  await next;
  delete globalThis.requestAnimationFrame;
  assert.ok(came);
});

test('cssPictures: a picture is told from a mask past a comment, a semicolon in a string, and a long list of gradients', async () => {
  const { cssPictures } = await load();
  const glows = Array(9).fill('radial-gradient(circle at 10% 20%, rgba(255,200,0,0) 0%, rgba(255,200,0,0) 60%)').join(', ');
  const plain = (css) => cssPictures(css).map((p) => [p.picture, p.plain]);
  assert.deepEqual(plain(`background: ${glows}, url(${PNG})`), [[true, true]]);
  assert.deepEqual(plain(`mask: ${glows}, url(${PNG})`), [[true, false]]);
  assert.deepEqual(plain(`mask:/*;*/url(${PNG})`), [[true, false]]);
  assert.deepEqual(plain(`background /*q*/ :url(${PNG})`), [[true, true]]);
  assert.deepEqual(plain(`content:";x:";background:url(${PNG})`), [[true, true]]);
});

test('an empty address is no picture', async () => {
  const { picturesUnder } = await load();
  assert.deepEqual(picturesUnder(parse('<img src="data:,"/><b style="background:url(data:,)"/>')), []);
});

test('drawingText leaves the name of a view out', async () => {
  const { drawingText } = await load();
  assert.equal(drawingText(`data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}#v`), '<svg/>');
});

test('untilWhole asks once whether it can see a picture that has not come in half a second', async () => {
  const { untilWhole } = await load();
  let t = 0;
  const asked = [];
  let seen = true;
  const doubt = async (missing) => {
    asked.push([t, ...missing]);
    seen = false;
  };
  const r = await untilWhole({ check: () => (seen ? ['a'] : []), paint: () => ({}), doubt, now: () => t, wait: async () => void (t += 100) });
  assert.deepEqual([asked, r.missing, t], [[[500, 'a']], [], 500]);
});

test('arrived: not while the logo equals its twin, however faint the picture is', async () => {
  const { arrived } = await load();
  const cells = (logo, twin) => [...logo, ...twin];
  const faint = { full: [254, 255, 255, 255], less: WHITE, alone: true };
  assert.equal(arrived(cells(WHITE, WHITE), 0, 4, faint, false), false);
  assert.equal(arrived(cells([254, 255, 255, 255], WHITE), 0, 4, faint, false), true);
  const strong = { full: [200, 0, 0, 255], less: WHITE, alone: true };
  assert.equal(arrived(cells(NONE, WHITE), 0, 4, strong, false), false, 'another look that is not the picture either');
  assert.equal(arrived(cells([190, 5, 5, 255], WHITE), 0, 4, strong, false), true);
  const shared = { full: [0, 0, 200, 255], less: [200, 0, 0, 255], alone: false };
  assert.equal(arrived(cells([200, 0, 0, 255], WHITE), 0, 4, shared, false), false, 'the picture under it arrived first');
  assert.equal(arrived(cells([0, 0, 200, 255], WHITE), 0, 4, shared, false), true);
});

// A picture arrives after so many looks at the strip; the clock counts the frames, 10 ms each.
const run = async ({ arrives, deadlineMs = 1000 }) => {
  const { untilWhole } = await load();
  const painted = [];
  let looks = 0;
  let t = 0;
  const r = await untilWhole({
    check: () => (arrives(++looks, painted.length) ? [] : ['a.svg']),
    paint: async () => {
      painted.push({ width: 100, after: looks });
      return painted.at(-1);
    },
    deadlineMs,
    now: () => t,
    wait: async () => void (t += 10),
  });
  return { ...r, painted, waited: t };
};

test('untilWhole paints once, with no wait, when everything is there', async () => {
  const r = await run({ arrives: () => true });
  assert.deepEqual([r.painted.length, r.waited, r.missing], [1, 0, []]);
});

test('untilWhole does not paint before every picture is there', async () => {
  const r = await run({ arrives: (looks) => looks >= 4 });
  assert.deepEqual([r.painted.length, r.canvas.after, r.waited], [1, 4, 30]);
  assert.deepEqual(r.missing, []);
});

test('untilWhole paints again when a picture went missing in the paint, and lets go of that canvas', async () => {
  const r = await run({ arrives: (looks) => looks !== 2 });
  assert.deepEqual(r.painted.map((c) => c.width), [0, 100]);
  assert.equal(r.canvas, r.painted[1]);
});

test('untilWhole asks how long the pictures still missing are worth', async () => {
  const r = await run({ arrives: () => false, deadlineMs: (missing) => (missing[0] === 'a.svg' ? 30 : 5000) });
  assert.equal(r.waited, 30);
});

test('untilWhole gives up at the deadline, paints what there is and names what is missing', async () => {
  const r = await run({ arrives: () => false, deadlineMs: 60 });
  assert.deepEqual([r.missing, r.canvas.width, r.waited, r.painted.length], [['a.svg'], 100, 60, 1]);
});
