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

const PANEL = `<div class="feybon-bg feybon-bg-full" data-feybon-media="image" role="img" aria-label="Studio" style="background-image:url('studio.png')"></div>`;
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
  // Every callout marked `spotlight` is lit (owner, 2026-12-12); snap fits a region only.
  assert.equal(r.callouts[1].spotlight, true);
  assert.equal(r.callouts[1].snap, undefined);
  assert.deepEqual(r.diagnostics.map((d) => d.code).sort(), ['picture-callout/snap-point']);
  assert.equal(readPictureCallouts('@callout{{A, for=C3}, style=arrow}').diagnostics[0].code, 'picture-callout/style');
});

test('an address that names no spot is kept with its problem, never drawn', () => {
  const r = readPictureCallouts('@callout{[{Gone, for=J9}, {Half, x=40}, {Here, for=B2}]}');
  assert.deepEqual(r.callouts.map((c) => c.problem ?? 'ok'), ['unknown-spot', 'missing-axis', 'ok']);
  const html = applyPictureCallouts(slide('@callout{[{Gone, for=J9}, {Here, for=B2}]}'));
  assert.deepEqual(modelOf(html).callouts.map((c) => c.n), [1], 'the drawn callouts are numbered 1..N');
  assert.match(html, /data-n="1"[^>]*><span class="picture-callout-n" aria-hidden="true"><span class="picture-callout-digit">1<\/span><\/span><span class="picture-callout-text">Here</);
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
  const quoted = `<section class="image"><h2>Notes</h2><blockquote><div class="feybon-bg feybon-bg-full" style="background-image:url('x.png')"></div></blockquote><p><code>@callout{{Here, for=C3}}</code></p></section>`;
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
const deck = (body, meta = '<!-- @meta{image} -->') => `---\npalette: indaco\n---\n\n${meta}\n\n## A\n\n![A lake](sample:photo-wide.jpg)\n\n${body}\n`;
const rules = (src) => findLegendSpans(src).map((f) => f.rule);

test('lint reads a picture’s callouts the way the render does, and is silent on good ones', () => {
  assert.deepEqual(rules(deck('`@callout{[{Present, x=82.9, y=3}, {Preview, x=49-99, y=29-73, spotlight}], style=chip}`')), []);
  // The failing arm: on a slide with no picture the same span is still a chart reader's, which takes no `x=`.
  assert.deepEqual(rules('---\npalette: indaco\n---\n\n## A\n\n`@callout{{Present, x=82.9, y=3}}`\n'), ['legend-span']);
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

// ── mark= and opacity= (the marker styles, 2026-12-11) ────────────────────────────────────────────────────────────────
const { MARKS } = require('../../../lib/core/picture-callouts.js');

test('mark= and opacity= read per callout and per record, and a callout’s own value wins', () => {
  const r = readPictureCallouts('@callout{[{A, for=C3, mark=dot, opacity=40}, {B, for=C3-E4}, {C, x=50, y=50, mark=Underline}], mark=brackets, opacity=60}');
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  assert.equal(r.diagnostics.length, 0);
  assert.deepEqual(r.callouts.map((c) => [c.mark, c.opacity]), [['dot', 40], ['brackets', 60], ['underline', 60]]);
  const model = modelOf(applyPictureCallouts(slide('@callout{[{A, for=C3, mark=ring, opacity=55}, {B, for=D4, opacity=100}]}')));
  assert.deepEqual(model.callouts.map((c) => [c.mark, c.opacity]), [['ring', 55], [undefined, undefined]], 'full strength writes nothing');
  // An existing deck, with neither word, writes the same model as before.
  assert.deepEqual(Object.keys(modelOf(applyPictureCallouts(slide('@callout{{A, for=C3}}'))).callouts[0]), ['n', 'spot']);
});

test('a bad mark= or opacity= is a diagnostic, and the callout still draws with the default', () => {
  const r = readPictureCallouts('@callout{[{A, for=C3, mark=star}, {B, for=D4, opacity=5}, {C, for=E5, opacity=60.5}], mark=circle, opacity=120}');
  assert.equal(r.ok, true);
  assert.deepEqual(r.diagnostics.map((d) => [d.code, d.args.word]), [
    ['picture-callout/mark', 'star'],
    ['picture-callout/opacity', '5'],
    ['picture-callout/opacity', '60.5'],
    ['picture-callout/mark', 'circle'],
    ['picture-callout/opacity', '120'],
  ]);
  assert.deepEqual(r.callouts.map((c) => [c.mark, c.opacity]), [[undefined, undefined], [undefined, undefined], [undefined, undefined]]);
});

test('the engine’s marks are Cartiglio’s, and the page keeps a mark and an opacity only from their sets', async () => {
  const { MARK_STYLES } = await import('@laticent/cartiglio');
  assert.deepEqual([...MARKS], [...MARK_STYLES]);
  const m = sanitizeModel(JSON.stringify({
    v: 1,
    callouts: [
      { n: 1, spot: { kind: 'point', x: 0.5, y: 0.5 }, mark: 'brackets', opacity: 40 },
      { n: 2, spot: { kind: 'point', x: 0.5, y: 0.5 }, mark: 'star', opacity: 4 },
      { n: 3, spot: { kind: 'point', x: 0.5, y: 0.5 }, mark: '<script>', opacity: '50' },
      { n: 4, spot: { kind: 'point', x: 0.5, y: 0.5 }, opacity: 100 },
    ],
  }));
  assert.deepEqual(m.callouts.map((c) => [c.mark, c.opacity]), [['brackets', 40], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
});

test('lint names a mark= or an opacity= the render cannot draw, with a fix', () => {
  const found = findLegendSpans(deck('`@callout{[{A, for=C3, mark=star}, {B, for=D4, opacity=5}], opacity=101}`'));
  assert.equal(found.length, 3);
  assert.match(found[0].message, /`mark=star` is not a callout mark/);
  assert.match(found[0].fix, /mark=brackets/);
  assert.match(found[1].message, /`opacity=5` is not a percent from 10 to 100/);
  assert.match(found[2].message, /`opacity=101`.*each callout/);
  assert.match(found[2].fix, /opacity=60/);
  assert.deepEqual(rules(deck('`@callout{[{A, for=C3, mark=underline, opacity=10}, {B, for=D4-E5, mark=ring}], mark=brackets, opacity=100}`')), []);
});

// ── color= (the theme's primary, or a categorical color) ─────────────────────────────────────────────────────────────
test('color= reads per callout and per record, primary is accent, and the badge and model carry it', () => {
  const r = readPictureCallouts('@callout{[{A, for=C3, color=cat-2}, {B, for=D4, color=Primary}, {C, for=E5}], color=cat-12}');
  assert.equal(r.diagnostics.length, 0, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.callouts.map((c) => c.color), ['cat-2', 'accent', 'cat-12']);
  const html = applyPictureCallouts(slide('@callout{[{A, for=C3, color=cat-5}, {B, for=D4}, {C, for=E5, color=accent}]}'));
  assert.deepEqual(modelOf(html).callouts.map((c) => c.color), ['cat-5', undefined, undefined], 'the primary is the default and writes nothing');
  assert.deepEqual([...html.matchAll(/<li class="picture-callout" data-n="(\d)"( data-color="[^"]+")?/g)].map((m) => m[2] || ''), [' data-color="cat-5"', '', '']);
  const m = sanitizeModel(JSON.stringify({ v: 1, callouts: [
    { n: 1, spot: { kind: 'point', x: 0.5, y: 0.5 }, color: 'cat-7' },
    { n: 2, spot: { kind: 'point', x: 0.5, y: 0.5 }, color: 'cat-13' },
    { n: 3, spot: { kind: 'point', x: 0.5, y: 0.5 }, color: 'red' },
  ] }));
  assert.deepEqual(m.callouts.map((c) => c.color), ['cat-7', undefined, undefined]);
});

test('lint names a color= the theme does not have, with a fix', () => {
  const found = findLegendSpans(deck('`@callout{[{A, for=C3, color=red}, {B, for=D4}], color=cat-13}`'));
  assert.equal(found.length, 2);
  assert.match(found[0].message, /`color=red` is not a callout color, so "A" draws in the theme's primary color/);
  assert.match(found[0].fix, /color=cat-1/);
  assert.match(found[1].message, /`color=cat-13`/);
  assert.deepEqual(rules(deck('`@callout{[{A, for=C3, color=cat-1}, {B, for=D4, color=primary}], color=accent}`')), []);
});

// ── weight= (how heavy every stroke draws) and label= (how a lane label or a key entry sets its words) ───────────────
test('weight= and label= read per callout and per record, and only a word off the default reaches the model', () => {
  const r = readPictureCallouts('@callout{[{A, for=C3, weight=Bold}, {B, for=D4, label=tag}, {C, for=E5}], weight=fine, label=plain}');
  assert.equal(r.diagnostics.length, 0, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.callouts.map((c) => [c.weight, c.label]), [['bold', 'plain'], ['fine', 'tag'], ['fine', 'plain']]);
  const html = applyPictureCallouts(slide('@callout{[{A, for=C3, weight=bold, label=tag}, {B, for=D4, weight=regular}]}'));
  assert.deepEqual(modelOf(html).callouts.map((c) => [c.weight, c.label]), [['bold', 'tag'], [undefined, undefined]], 'the defaults write nothing');
});

test('the page keeps a weight= and a label= only from their sets', () => {
  const m = sanitizeModel(JSON.stringify({ v: 1, callouts: [
    { n: 1, spot: { kind: 'point', x: 0.5, y: 0.5 }, weight: 'bold', label: 'tag' },
    { n: 2, spot: { kind: 'point', x: 0.5, y: 0.5 }, weight: 9, label: '"><b>' },
    { n: 3, spot: { kind: 'point', x: 0.5, y: 0.5 }, weight: 'fine', label: 'plain' },
  ] }));
  assert.deepEqual(m.callouts.map((c) => [c.weight, c.label]), [['bold', 'tag'], [undefined, undefined], ['fine', 'plain']]);
});

test('lint names a weight= or a label= the render cannot draw, with a fix', () => {
  const found = findLegendSpans(deck('`@callout{[{A, for=C3, weight=heavy}, {B, for=D4, label=bubble}], weight=2}`'));
  assert.equal(found.length, 3);
  assert.match(found[0].message, /`weight=heavy` is not a callout weight, so "A" draws its mark and leader at the regular weight/);
  assert.match(found[0].fix, /weight=bold/);
  assert.match(found[1].message, /`label=bubble` is not a label look, so "B" sets its label plain, its words alone/);
  // dim= is a record setting: a word outside its set names itself and says what draws instead.
  const dim = findLegendSpans(deck('`@callout{[{A, for=C3, spotlight}], dim=stage}`'));
  assert.equal(dim.length, 1);
  assert.match(dim[0].message, /`dim=stage` is not a spotlight dim, so a spotlight dims the picture alone/);
  assert.match(dim[0].fix, /dim=slide/);
  assert.deepEqual(rules(deck('`@callout{[{A, for=C3, spotlight}], dim=slide}`')), []);
  assert.match(found[1].fix, /label=tag/);
  assert.match(found[2].message, /`weight=2`.*each callout/);
  assert.deepEqual(rules(deck('`@callout{[{A, for=C3, weight=fine, label=plain}, {B, for=D4, label=tag}], weight=bold, label=plate}`')), []);
});

test('the model carries the picture’s texture as digits only, and the page refuses any other shape', async () => {
  const stamped = modelOf(await stampPictureCallouts(exportDoc(), host(128)));
  assert.match(stamped.texture, /^32:16:[0-9]{512}$/);
  const keep = sanitizeModel(JSON.stringify({ v: 1, texture: '2:1:09', callouts: [{ n: 1, spot: { kind: 'point', x: 0.5, y: 0.5 } }] }));
  assert.deepEqual(keep.texture, { cols: 2, rows: 1, cells: [0, 9] });
  for (const texture of ['2:1:0x', '2:2:09', '<b>', 99, '1:1:9:9']) {
    assert.equal(sanitizeModel(JSON.stringify({ v: 1, texture, callouts: [{ n: 1, spot: { kind: 'point', x: 0.5, y: 0.5 } }] })).texture, undefined, String(texture));
  }
});

test('a phone screenshot’s texture fits the shape the page reads', async () => {
  const { textureOf } = await import('@laticent/cartiglio');
  const { writeTexture, readTexture } = require('../../../lib/transformers/picture-callouts-place.js');
  const w = 118;
  const h = 256; // 390x844, sampled to a 256px long side, as the export reads it
  const t = textureOf({ w, h, data: new Float32Array(w * h).fill(0.5) }, 32);
  assert.ok(readTexture(writeTexture(t)), `${t.cols}x${t.rows} must read back`);
});

// A list waiting on the router carries `data-routing`, and the CLI waits for it to clear before any capture. A list no
// answer is coming for must leave that state, or every capture waits out the full deadline and the list is never placed
// (checker finding, PR #4053). FALSIFIABLE: without `unroute`, both lists below keep `data-routing`.
test('a list no routing answer is coming for leaves the routing state', () => {
  const { _routing } = require('../../../lib/transformers/picture-callouts-place.js');
  const fakeList = () => {
    const attrs = new Map([['data-routing', '']]);
    return {
      isConnected: true,
      ownerDocument: { defaultView: null }, // no window, so no worker: the answer is null at once
      __pcAsked: null,
      __pcGiven: {},
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: (k) => attrs.delete(k),
      hasAttribute: (k) => attrs.has(k),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    };
  };
  // The worker's answer lands, and placing the list again throws (this stand-in is no element).
  const asked = fakeList();
  _routing.ask(asked, [{ shapes: [], edges: [] }, {}, {}, { probe: 'unroute' }]);
  assert.equal(asked.hasAttribute('data-routing'), false, 'a failed re-place after the answer leaves the list routing');
  assert.equal(asked.__pcAsked, null);
  // A placing pass that measured nothing, or threw.
  const job = { list: fakeList(), art: null, items: [], prior: [], priorStyle: null };
  job.list.__pcAsked = 'k';
  _routing.abandon(job);
  assert.equal(job.list.hasAttribute('data-routing'), false, 'an abandoned pass leaves the list routing');
  assert.equal(job.list.__pcAsked, null);
});

// Every label look an author asks for reaches the page, and an all-plain record is told apart from an unset one, so the
// key can drop its plate (grader finding, PR #4053). FALSIFIABLE: the page's label set lacked `plate`, and the engine
// wrote nothing for `plain`, so `plate` drew plain and an all-plain key kept its plate.
test('each label look the author asks for reaches the page', () => {
  const look = (rec) => sanitizeModel(JSON.stringify(modelOf(applyPictureCallouts(slide(rec))))).callouts.map((c) => c.label);
  assert.deepEqual(look('@callout{[{A, for=C3}, {B, for=D4}], label=plate}'), ['plate', 'plate']);
  assert.deepEqual(look('@callout{[{A, for=C3}, {B, for=D4}], label=plain}'), ['plain', 'plain']);
  assert.deepEqual(look('@callout{[{A, for=C3}, {B, for=D4, label=tag}]}'), [undefined, 'tag'], 'unset writes nothing');
});

// What a spotlight dims (owner, 2026-12-12: "power to the people"): `dim=picture`, the default, writes nothing, so a page
// that never asked keeps its bytes; `dim=slide` reaches the page and survives its guard; anything else is a diagnostic.
// FALSIFIABLE: with `dim` dropped by the model or by sanitizeModel, the slide-wide dim never reaches the drawing.
test('dim= reaches the page for slide, writes nothing for picture, and names a bad word', () => {
  const dimOf = (rec) => sanitizeModel(JSON.stringify(modelOf(applyPictureCallouts(slide(rec))))).dim;
  assert.equal(dimOf('@callout{[{A, for=C3, spotlight}], dim=slide}'), 'slide');
  assert.equal(dimOf('@callout{[{A, for=C3, spotlight}], dim=picture}'), undefined);
  assert.equal(dimOf('@callout{[{A, for=C3, spotlight}]}'), undefined);
  assert.equal(modelOf(applyPictureCallouts(slide('@callout{[{A, for=C3, spotlight}], dim=picture}'))).dim, undefined, 'the default writes no key');
  const bad = readPictureCallouts('@callout{[{A, for=C3, spotlight}], dim=stage}');
  assert.deepEqual(bad.diagnostics.map((d) => d.code), ['picture-callout/dim']);
  assert.equal(bad.dim, undefined);
  assert.equal(sanitizeModel(JSON.stringify({ v: 1, callouts: [{ n: 1, spot: { kind: 'point', x: 0.5, y: 0.5 } }], dim: '<x>' }))?.dim, undefined, 'the guard keeps slide only');
});

// A callout reads in the deck's chart voice (owner, 2026-12-12): its words in `--chart-text-face`, its numbers in
// `--chart-figure-face` with tabular lining figures, and Cartiglio's faces pointed at the same tokens.
// FALSIFIABLE: the labels and numbers inherited the section's face and Cartiglio's digits the page's.
test('callouts take the deck chart faces', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../lib/base/base.media.css'), 'utf8');
  assert.match(css, /--cartiglio-font: var\(--chart-text-face\);/);
  assert.match(css, /--cartiglio-number-font: var\(--chart-figure-face\);/);
  assert.match(css, /section > \.picture-callouts \{[^}]*font-family: var\(--chart-text-face\);/);
  assert.match(css, /\.picture-callout-n \{[^}]*font-family: var\(--chart-figure-face\);[^}]*tabular-nums lining-nums;/);
});

test('the preview lays its text out before it waits for the fonts, so a label is not measured in the fallback face', async () => {
  // A face is fetched once text that uses it is laid out: `fonts.ready` read before that answers at once.
  const order = [];
  const documentElement = { hasAttribute: () => false, get offsetHeight() { order.push('layout'); return 0; } };
  const fonts = { get ready() { order.push('ready'); return Promise.resolve(); } };
  const list = { hasAttribute: () => false, parentElement: null, previousElementSibling: null, closest: () => null };
  const root = { ownerDocument: { documentElement, fonts }, querySelectorAll: (q) => (q.includes('picture-callouts') && !q.includes('grid') ? [list] : []) };
  await require('../../../lib/transformers/picture-callouts.js').applyToDom(root);
  assert.deepEqual(order, ['layout', 'ready']);
});
