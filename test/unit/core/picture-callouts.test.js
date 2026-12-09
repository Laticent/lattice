/**
 * Callouts on a picture, the engine half and the page model's guard
 * (lib/core/picture-callouts.js, lib/transformers/picture-callouts-place.js;
 * engineering/decisions/2026-12-09-image-callouts.md).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPictureCallouts, readPictureCallouts, placeWords } = require('../../../lib/core/picture-callouts.js');
const { sanitizeModel, axisFraction } = require('../../../lib/transformers/picture-callouts-place.js');
const { wrapImageText } = require('../../../lib/core/bg-image.js');

const PANEL = `<div class="lattice-bg lattice-bg-full" data-lattice-media="image" role="img" aria-label="Studio" style="background-image:url('studio.png')"></div>`;
const slide = (callout, prose = '<h2>Three controls run the whole Studio.</h2>') =>
  `<section class="image">${prose}${PANEL}<p><code>${callout}</code></p></section>`;
const modelOf = (html) => JSON.parse(html.match(/data-cartiglio="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));

test('every address form reads, in the house notation', () => {
  const r = readPictureCallouts('@callout{[{Grid, for=C3}, {Span, for=C3-E4}, {Named, for=TL}, {Point, x=62, y=38}, {Region, x=47.5-98.6, y=28-74}]}');
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.callouts.map((c) => c.spot.kind), ['point', 'region', 'point', 'point', 'region']);
  assert.deepEqual(r.callouts[3].spot, { kind: 'point', x: 0.62, y: 0.38 });
  assert.equal(r.diagnostics.length, 0);
});

test('the record words: style=, spotlight and snap, each checked', () => {
  const r = readPictureCallouts('@callout{[{A, for=C3-E4, spotlight, snap}, {B, for=D5, spotlight, snap}], style=chip}');
  assert.equal(r.style, 'chip');
  assert.equal(r.callouts[0].spotlight, true);
  assert.equal(r.callouts[0].snap, true);
  // One spotlight per slide, and snap fits a region only: both said, neither drawn twice.
  assert.equal(r.callouts[1].spotlight, undefined);
  assert.equal(r.callouts[1].snap, undefined);
  assert.deepEqual(r.diagnostics.map((d) => d.code).sort(), ['picture-callout/snap-point', 'picture-callout/spotlight-twice']);
  assert.equal(readPictureCallouts('@callout{{A, for=C3}, style=arrow}').diagnostics[0].code, 'picture-callout/style');
});

test('an address that names no spot is kept with its problem, never drawn', () => {
  const r = readPictureCallouts('@callout{[{Gone, for=J9}, {Half, x=40}, {Here, for=B2}]}');
  assert.deepEqual(r.callouts.map((c) => c.problem ?? 'ok'), ['unknown-spot', 'missing-axis', 'ok']);
  const html = applyPictureCallouts(slide('@callout{[{Gone, for=J9}, {Here, for=B2}]}'));
  assert.deepEqual(modelOf(html).callouts.map((c) => c.n), [1], 'the drawn callouts are numbered 1..N');
  assert.match(html, /data-n="1"[^>]*><span class="picture-callout-n" aria-hidden="true">1<\/span><span class="picture-callout-text">Here</);
});

test('the paragraph leaves the slide, and the list sits right after the panel', () => {
  const html = applyPictureCallouts(slide('@callout{{Present, x=83.5, y=3}}'));
  assert.doesNotMatch(html, /<code>@callout/);
  assert.match(html, /<\/div><ol class="picture-callouts" data-cartiglio="/);
  // Idempotent on the list itself, not on a missing `@callout`: a second span on the slide must not draw a second list.
  const again = html.replace('</section>', '<p><code>@callout{{Again, for=C3}}</code></p></section>');
  assert.equal(applyPictureCallouts(again), again, 'idempotent');
});

test('a raw panel quoted in a blockquote is the quote’s content: no callout attaches to it', () => {
  const quoted = `<section class="image"><h2>Notes</h2><blockquote><div class="lattice-bg lattice-bg-full" style="background-image:url('x.png')"></div></blockquote><p><code>@callout{{Here, for=C3}}</code></p></section>`;
  assert.equal(applyPictureCallouts(quoted), quoted);
  // The same slide with its own panel at section level does attach, after that panel and not inside the quote.
  const own = quoted.replace('<h2>Notes</h2>', `<h2>Notes</h2>${PANEL}`);
  assert.match(applyPictureCallouts(own), new RegExp(`${PANEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<ol class="picture-callouts"`));
});

test('the author’s words are escaped into the list and never into the model', () => {
  // As markdown-it writes a code span: the author's markup arrives escaped, and plainText decodes it back to words.
  const html = applyPictureCallouts(slide('@callout{{"&lt;img src=x onerror=alert(1)&gt;", for=C3, detail="a \\&quot;quote\\&quot; &amp; &lt;b&gt;"}}'));
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /<span class="picture-callout-text">&lt;img src=x onerror=alert\(1\)&gt;<\/span>/);
  assert.match(html, /title="a &quot;quote&quot; &amp; &lt;b&gt;"/);
  const model = modelOf(html);
  assert.doesNotMatch(JSON.stringify(model), /img|quote/);
});

test('a slide with no picture, or a span that does not read, is left alone', () => {
  const noPanel = '<section><h2>T</h2><p><code>@callout{{A, for=C3}}</code></p></section>';
  assert.equal(applyPictureCallouts(noPanel), noPanel);
  const bad = slide('@callout{{A, x=1');
  assert.equal(applyPictureCallouts(bad), bad);
});

test('a slide whose only prose was the callout keeps no empty text card', () => {
  const html = wrapImageText(applyPictureCallouts(`<section class="image">${PANEL}<p><code>@callout{{A, for=C3}}</code></p></section>`));
  assert.doesNotMatch(html, /image-text/);
  const withProse = wrapImageText(applyPictureCallouts(slide('@callout{{A, for=C3}}')));
  assert.match(withProse, /<\/ol><div class="image-text"><h2>/, 'the list stays out of the text card');
});

test('placeWords names where a spot is, for a listener', () => {
  assert.equal(placeWords({ kind: 'point', x: 0.1, y: 0.1 }), 'upper left');
  assert.equal(placeWords({ kind: 'point', x: 0.5, y: 0.5 }), 'center');
  assert.equal(placeWords({ kind: 'region', x0: 0.6, y0: 0.4, x1: 1, y1: 0.6 }), 'right');
});

test('the page rebuilds a forged model from numbers and closed words only', () => {
  assert.equal(sanitizeModel('not json'), null);
  assert.equal(sanitizeModel('{"v":2,"callouts":[]}'), null);
  const m = sanitizeModel(JSON.stringify({
    v: 1,
    style: 'javascript:alert(1)',
    natural: { w: 1e9, h: 10 },
    callouts: [
      { n: 1, spot: { kind: 'point', x: 4, y: -3 }, ink: 'red', onclick: 'x' },
      { n: 2, spot: { kind: 'region', x0: 0.5, y0: 0.5, x1: 0.2, y1: 0.9 } },
      { n: 1.5, spot: { kind: 'point', x: 0.5, y: 0.5 } },
      { n: 3, spot: { kind: 'point', x: 0.2, y: 0.3 }, snap: true, spotlight: 'yes', ink: 'dark' },
    ],
  }));
  assert.deepEqual(m, { callouts: [{ n: 1, spot: { kind: 'point', x: 1, y: 0 } }, { n: 3, spot: { kind: 'point', x: 0.2, y: 0.3 }, ink: 'dark' }] });
});

test('a crop position reads as a fraction', () => {
  assert.deepEqual(['50%', 'left', 'bottom', '0px', '120%'].map(axisFraction), [0.5, 0, 1, 0, 1]);
});

// ── lint (lib/authoring/lint-core.js `pictureCalloutFindings`) ─────────────────────────────────────────────────────────
const { findLegendSpans } = require('../../../lib/authoring/lint-core.js');
const deck = (body, meta = '<!-- @meta{image} -->') => `---\ntheme: indaco\n---\n\n${meta}\n\n## A\n\n![A lake](sample:photo-wide.jpg)\n\n${body}\n`;
const rules = (src) => findLegendSpans(src).map((f) => f.rule);

test('lint reads a picture’s callouts the way the render does, and is silent on good ones', () => {
  assert.deepEqual(rules(deck('`@callout{[{Present, x=82.9, y=3}, {Preview, x=49-99, y=29-73, spotlight}], style=chip}`')), []);
  // The failing arm: on a slide with no picture the same span is still a chart reader's, which takes no `x=`.
  assert.deepEqual(rules('---\ntheme: indaco\n---\n\n## A\n\n`@callout{{Present, x=82.9, y=3}}`\n'), ['legend-span']);
});

test('lint names each mistake the render would quietly drop', () => {
  assert.deepEqual(rules(deck('`@callout{[{Gone, for=J9}, {B, for=C3}]}`')), ['callout-address']);
  const comma = findLegendSpans(deck('`@callout{[{Our surveyor, for scale, x=22, y=40}, {B, for=C3}]}`'));
  assert.match(comma[0].fix, /Quote a label/);
  assert.equal(rules(deck('`@callout{[{A, for=A1}, {B, for=B2}, {C, for=C3}, {D, for=D4}, {E, for=E5}, {F, for=F6}]}`'))[0], 'callout-crowded');
  assert.deepEqual(rules(deck('`@callout{[{A, for=A1}, {B, for=B2}, {C, for=C3}, {D, for=D4}, {E, for=E5}, {F, for=F6}], style=pin}`')), []);
  // A lone Markdown picture makes a picture slide whatever the layout.
  assert.deepEqual(rules(deck('`@callout{{Gone, for=J9}}`', '<!-- @meta{content} -->')), ['callout-address']);
});

// ── the CLI's pixel stamp (lib/export/picture-callouts-stamp.js) ──────────────────────────────────────────────────────
const { stampPictureCallouts } = require('../../../lib/export/picture-callouts-stamp.js');
const exportDoc = () => `<section class="image">${applyPictureCallouts(slide('@callout{[{A, for=C3}, {B, for=C3-E4, snap}]}')).replace(/^<section class="image">/, '').replace(/<\/section>$/, '')}</section>`;
const host = (value) => ({
  readPhoto: () => ({ bytes: Buffer.from('x'), mime: 'image/png', width: 800, height: 400 }),
  // Opaque gray: lumaOf composes alpha over white, so a transparent dark pixel reads as light.
  samplePixels: async (_uri, _rect, w, h) => Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : value)),
});

test('the export stamps the picture’s size and each mark’s ink from its pixels', async () => {
  const bright = modelOf(await stampPictureCallouts(exportDoc(), host(250)));
  assert.deepEqual(bright.natural, { w: 800, h: 400 });
  assert.deepEqual(bright.callouts.map((c) => c.ink), ['dark', 'dark']);
  const dark = modelOf(await stampPictureCallouts(exportDoc(), host(8)));
  assert.deepEqual(dark.callouts.map((c) => c.ink), ['light', 'light']);
});

test('a snap that finds no subject says so, and a picture it cannot read leaves the slide as it was', async () => {
  const said = [];
  await stampPictureCallouts(exportDoc(), { ...host(128), warn: (m) => said.push(m) });
  assert.equal(said.length, 1, 'a flat picture has no subject to snap to');
  assert.match(said[0], /callout 2 .*snap/);
  const doc = exportDoc();
  assert.equal(await stampPictureCallouts(doc, { readPhoto: () => null, samplePixels: async () => null }), doc);
});
