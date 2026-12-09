/**
 * picture-callouts.js — the ENGINE half of callouts on a picture (engineering/decisions/2026-12-09-image-callouts.md).
 *
 * A slide whose figure is a picture (the `image` layout's panel, or an `@image` record placed as a panel or background)
 * reads `@callout{…}` the way a chart does, with targets on the picture: `for=C3`, `for=C3-E4`, `for=top-left`, or
 * `x=62, y=38` and `x=48-99, y=28-74` (house notation, engineering/house-style.md § Notation). This pass:
 *
 *   1. lifts the callout paragraph out of the slide, so it never prints as code;
 *   2. reads each entry's address with Cartiglio (lib/core/cartiglio-address.generated.js, built from source);
 *   3. writes the labels as an ordered list beside the panel, `<ol class="picture-callouts">`, the author's words
 *      escaped here and nowhere else, and the drawing's model on `data-cartiglio`: numbers and closed words only.
 *
 * The page places the list and draws the marks after layout, because only the page knows the crop (the runtime:
 * lib/transformers/picture-callouts.js; the CLI export: lib/transformers/picture-callouts-place.js, through `lattice.js`).
 * A host that runs neither still reads the labels: they are a real list in reading order.
 *
 * Pure: strings in, strings out. No DOM, no fs (HARD RULE #1). Called by BOTH render paths, before `wrapImageText`,
 * so a slide whose only prose was the callout keeps no empty text card: `applyImageStructure` (lib/engine/index.js)
 * and the CLI's per-section fixups (lattice.js). Idempotent: a section that already carries the list is left alone.
 */

const { parse: segnoParse } = require('@laticent/segno/read');
const { plainText } = require('@laticent/ordito');
const { coreSlot } = require('./segno-slots.js');
const { legendBody, spanKind } = require('./legend');
const { codeParagraphs } = require('./code-paragraph');
const { readAddress, cellName } = require('./cartiglio-address.generated.js');
const { slidePanelSpans } = require('./bg-image');

const STYLES = Object.freeze(['leader', 'chip', 'pin']);
/** The list's class: `wrapImageText` peels it (lib/core/bg-image.js), and the page finds it by this name. */
const LIST_CLASS = 'picture-callouts';
const MODEL_ATTR = 'data-cartiglio';
/** A picture's panel, as every host writes it: the image plugin (lib/plugins/image/image.inline.js) and the `![bg]` lift. */

const escHtml = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const escAttr = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function diag(code, args = {}) {
  return { code, severity: 'warning', args };
}

/** Round to 4 places: a picture-space fraction, so the model is short and two renders write the same bytes. */
const r4 = (n) => Math.round(n * 10000) / 10000;

function spotModel(spot) {
  return spot.kind === 'point'
    ? { kind: 'point', x: r4(spot.x), y: r4(spot.y) }
    : { kind: 'region', x0: r4(spot.x0), y0: r4(spot.y0), x1: r4(spot.x1), y1: r4(spot.y1) };
}

/** Where a spot is, in words a listener can find: "upper left", "center". For the description (§4.5). */
function placeWords(spot) {
  const x = spot.kind === 'point' ? spot.x : (spot.x0 + spot.x1) / 2;
  const y = spot.kind === 'point' ? spot.y : (spot.y0 + spot.y1) / 2;
  const v = y < 1 / 3 ? 'upper' : y > 2 / 3 ? 'lower' : '';
  const h = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : '';
  return [v, h].filter(Boolean).join(' ') || 'center';
}

/**
 * Read a callout span for a picture. Each entry reads through the `picture-callout` slot (lib/core/segno-slots.js),
 * and the record may carry `style=leader|chip|pin`. An entry whose address does not read is kept with its `problem`,
 * so lint can name it; it is never drawn.
 *
 * @param {string} text  the span, `@callout{…}`, braces included
 * @returns {{ok: boolean, style: string|null, callouts: object[], diagnostics: object[]}}
 */
function readPictureCallouts(text) {
  const diagnostics = [];
  if (spanKind(text) !== 'callout') return { ok: false, style: null, callouts: [], diagnostics };
  const body = legendBody(text);
  const p = body === null ? { ok: false } : segnoParse(body);
  if (!p.ok || p.item.name !== null || p.item.tag || p.item.value.kind !== 'record') {
    return { ok: false, style: null, callouts: [], diagnostics: [diag('picture-callout/syntax')] };
  }
  let style = null;
  const callouts = [];
  for (const it of p.item.value.items) {
    const v = it.value;
    if (it.name === 'style') {
      if (v.kind === 'scalar' && STYLES.includes(String(v.text).toLowerCase())) style = String(v.text).toLowerCase();
      else diagnostics.push(diag('picture-callout/style', { word: v.text ?? '' }));
      continue;
    }
    const records = it.name === null && v.kind === 'list' ? v.items.filter(Boolean) : it.name === null && v.kind === 'record' ? [v] : null;
    if (!records) {
      diagnostics.push(diag('picture-callout/item', { item: body.slice(it.from, it.to) }));
      continue;
    }
    for (const r of records) {
      const read = coreSlot('picture-callout').read(body.slice(r.from, r.to));
      if (!read.ok) {
        diagnostics.push(diag('picture-callout/entry', { reason: read.diagnostics.map((d) => d.message).join('; ') }));
        continue;
      }
      const e = read.value;
      const words = {};
      if (e.for !== undefined) words.for = String(e.for);
      if (e.x !== undefined) words.x = String(e.x);
      if (e.y !== undefined) words.y = String(e.y);
      const at = readAddress(words);
      const callout = { text: String(e.text ?? ''), n: callouts.length + 1 };
      if (e.detail) callout.detail = String(e.detail);
      if (e.spotlight) callout.spotlight = true;
      if (e.snap) callout.snap = true;
      if (at.ok) callout.spot = at.spot;
      else {
        callout.problem = at.problem;
        diagnostics.push(diag('picture-callout/address', { text: callout.text, problem: at.problem, detail: at.detail }));
      }
      callouts.push(callout);
    }
  }
  if (!callouts.length) {
    diagnostics.push(diag('picture-callout/empty'));
    return { ok: false, style, callouts, diagnostics };
  }
  // One spotlight per slide (§4.4): the first one an author wrote keeps it.
  const lit = callouts.filter((c) => c.spotlight);
  for (const c of lit.slice(1)) {
    delete c.spotlight;
    diagnostics.push(diag('picture-callout/spotlight-twice', { text: c.text }));
  }
  for (const c of callouts) {
    if (c.snap && c.spot && c.spot.kind !== 'region') {
      delete c.snap;
      diagnostics.push(diag('picture-callout/snap-point', { text: c.text }));
    }
  }
  return { ok: true, style, callouts, diagnostics };
}

/**
 * The list the page places, from a read span. Only callouts with a spot are drawn, numbered 1..N in the order
 * written, so the badge, the label and the reading order agree (§4.5).
 */
function listHtml(read) {
  const drawn = read.callouts.filter((c) => c.spot);
  if (!drawn.length) return '';
  const model = { v: 1, callouts: drawn.map((c, i) => ({ n: i + 1, spot: spotModel(c.spot), ...(c.spotlight ? { spotlight: true } : {}), ...(c.snap ? { snap: true } : {}) })) };
  if (read.style) model.style = read.style;
  const items = drawn.map((c, i) => {
    const where = `Callout ${i + 1}, ${placeWords(c.spot)}`;
    const tip = c.detail ? ` title="${escAttr(c.detail)}"` : '';
    const detail = c.detail ? `<span class="picture-callout-detail">${escHtml(c.detail)}</span>` : '';
    return `<li class="picture-callout" data-n="${i + 1}" aria-label="${escAttr(`${where}: ${c.text}`)}"${tip}><span class="picture-callout-n" aria-hidden="true">${i + 1}</span><span class="picture-callout-text">${escHtml(c.text)}</span>${detail}</li>`;
  });
  return `<ol class="${LIST_CLASS}" ${MODEL_ATTR}="${escAttr(JSON.stringify(model))}" aria-label="Callouts">${items.join('')}</ol>`;
}

/**
 * The engine pass, on one section's HTML: when the slide places a picture panel and carries a `@callout` paragraph
 * that reads, remove the paragraph and put the list right after the panel. A span that does not read stays where it
 * is, so the author sees what they wrote; lint says why (lib/authoring/lint-core.js).
 *
 * @param {string} sectionHtml
 * @returns {string}
 */
function applyPictureCallouts(sectionHtml) {
  if (typeof sectionHtml !== 'string' || sectionHtml.indexOf('@callout') === -1) return sectionHtml;
  if (sectionHtml.indexOf(`class="${LIST_CLASS}"`) !== -1) return sectionHtml; // idempotent
  if (panelEnd(sectionHtml) === -1) return sectionHtml;
  // A chart on the same slide has already lifted its own callouts (lib/plugins/chart-family/shared/callout-core.js runs
  // in the chart's transform, before this pass), so any `@callout` still here belongs to the picture.
  for (const m of codeParagraphs(sectionHtml, { tight: true })) {
    const text = plainText(m.inner);
    if (legendBody(text) === null || spanKind(text) !== 'callout') continue;
    const read = readPictureCallouts(text);
    const list = read.ok ? listHtml(read) : '';
    if (!list) continue;
    const html = sectionHtml.slice(0, m.index) + sectionHtml.slice(m.end);
    // After the panel's own closing tag: the panel holds the tone and finish layers, never a list.
    const at = panelEnd(html);
    if (at === -1) return sectionHtml;
    return html.slice(0, at) + list + html.slice(at);
  }
  return sectionHtml;
}

/**
 * The index just past the slide's own first picture panel, -1 when it has none. The slide's own, as wrapImageText
 * decides it (bg-image.js slidePanelSpans): an author's raw panel quoted in a blockquote or a list item is that
 * block's content, and a callout must never attach to it.
 */
function panelEnd(sectionHtml) {
  const open = /^\s*<section\b[^>]*>/i.exec(sectionHtml);
  if (!open) return -1;
  const [first] = slidePanelSpans(sectionHtml.slice(open[0].length));
  return first ? open[0].length + first[1] : -1;
}

module.exports = { applyPictureCallouts, readPictureCallouts, listHtml, placeWords, cellName, LIST_CLASS, MODEL_ATTR, STYLES };
