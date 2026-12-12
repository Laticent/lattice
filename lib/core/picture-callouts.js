/**
 * picture-callouts.js — the ENGINE half of callouts on a picture (engineering/decisions/2026-12-09-image-callouts.md).
 *
 * A slide whose figure is a picture (the `image` layout's panel, or an `@image` record placed as a panel or background)
 * reads `@callout{…}` the way a chart does, with targets on the picture: `for=C3`, `for=C3-E4`, `for=top-left`, or
 * `x=62, y=38` and `x=48-99, y=28-74` (house notation, engineering/house-style.md § Notation). This pass:
 *
 *   1. lifts the callout paragraph out of the slide, so it never prints as code;
 *   2. reads each entry's address with Cartiglio (`@laticent/cartiglio/address`, the 3 KB reader alone);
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
const { readAddress, cellName } = require('@laticent/cartiglio/address');
const { slidePanelSpans } = require('./bg-image');

const STYLES = Object.freeze(['leader', 'chip', 'pin']);
/** How a callout marks its spot (Cartiglio's MARK_STYLES; a unit test holds the two equal). */
const MARKS = Object.freeze(['box', 'ring', 'brackets', 'underline', 'dot']);
/** `opacity=` is a whole percent, house notation (`image-card-65`): from 10, the faintest that reads, to 100. */
const OPACITY_MIN = 10;
const OPACITY_MAX = 100;

/** `color=`: the theme's primary (`accent`, also written `primary`) or one of its twelve categorical colors. */
const COLORS = Object.freeze(['accent', ...Array.from({ length: 12 }, (_, i) => `cat-${i + 1}`)]);

/** `weight=`: how heavy every stroke of the callout draws (its mark, the mark's edge, its leader). */
const WEIGHTS = Object.freeze(['fine', 'regular', 'bold']);
/** The multiple each weight draws every stroke at: Cartiglio reads the number, the stylesheet multiplies by it. */
const WEIGHT_SCALE = Object.freeze({ fine: 0.7, regular: 1, bold: 1.4 });
/** `label=`: how a lane label or a key entry sets its words. A chip keeps its plate whatever it says. */
const LABELS = Object.freeze(['plate', 'plain', 'tag']);
/**
 * `dim=`: what a spotlight darkens around its lit openings. `picture` (the default) dims the photo alone, so the slide's
 * words, its ground and its page number keep their strength; `slide` dims the whole slide, a stronger theater effect.
 * A record setting only: the dim is one layer per picture (owner, 2026-12-12: "power to the people").
 */
const DIMS = Object.freeze(['picture', 'slide']);

/** A `color=` word, `primary` read as `accent`, or null when it is not one. */
const readColor = (v) => {
  const w = String(v ?? '').trim().toLowerCase();
  if (w === 'primary') return 'accent';
  return COLORS.includes(w) ? w : null;
};
/** A word from a closed set, lowercased, or null when it is not one. */
const readWord = (set) => (v) => {
  const w = String(v ?? '').trim().toLowerCase();
  return set.includes(w) ? w : null;
};
const readWeight = readWord(WEIGHTS);
const readLabel = readWord(LABELS);
const readDim = readWord(DIMS);
/** A `mark=` word, or null when it is not one. */
const readMark = (v) => {
  const w = String(v ?? '').trim().toLowerCase();
  return MARKS.includes(w) ? w : null;
};
/** An `opacity=` percent, or null when it is not a whole number from 10 to 100. */
const readOpacity = (v) => {
  const w = String(v ?? '').trim();
  if (!/^\d{1,3}$/.test(w)) return null;
  const n = Number(w);
  return n >= OPACITY_MIN && n <= OPACITY_MAX ? n : null;
};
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
 * and the record may carry `style=leader|chip|pin`. `mark=box|ring|brackets|underline|dot` and `opacity=10..100` go on
 * an entry or on the record, where they are the default for every entry that names none. A value outside its set is a
 * diagnostic, and the callout draws with the default. `color=accent|primary|cat-1..cat-12` works the same way: the
 * callout's mark, leader and number draw in the theme's primary (the default) or that categorical color. So do
 * `weight=fine|regular|bold` (every stroke at 0.7, 1 or 1.4 times) and `label=plate|plain|tag` (how a lane label or a
 * key entry sets its words). `dim=picture|slide` goes on the record only: what a spotlight darkens. An entry whose address does not read is kept with its
 * `problem`, so lint can name it; it is never drawn.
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
  let mark = null;
  let opacity = null;
  let color = null;
  let weight = null;
  let label = null;
  let dim = null;
  const callouts = [];
  for (const it of p.item.value.items) {
    const v = it.value;
    if (it.name === 'style') {
      if (v.kind === 'scalar' && STYLES.includes(String(v.text).toLowerCase())) style = String(v.text).toLowerCase();
      else diagnostics.push(diag('picture-callout/style', { word: v.text ?? '' }));
      continue;
    }
    if (it.name === 'mark') {
      mark = v.kind === 'scalar' ? readMark(v.text) : null;
      if (!mark) diagnostics.push(diag('picture-callout/mark', { word: v.text ?? '' }));
      continue;
    }
    if (it.name === 'opacity') {
      opacity = v.kind === 'scalar' ? readOpacity(v.text) : null;
      if (opacity === null) diagnostics.push(diag('picture-callout/opacity', { word: v.text ?? '' }));
      continue;
    }
    if (it.name === 'color') {
      color = v.kind === 'scalar' ? readColor(v.text) : null;
      if (!color) diagnostics.push(diag('picture-callout/color', { word: v.text ?? '' }));
      continue;
    }
    if (it.name === 'weight') {
      weight = v.kind === 'scalar' ? readWeight(v.text) : null;
      if (!weight) diagnostics.push(diag('picture-callout/weight', { word: v.text ?? '' }));
      continue;
    }
    if (it.name === 'label') {
      label = v.kind === 'scalar' ? readLabel(v.text) : null;
      if (!label) diagnostics.push(diag('picture-callout/label', { word: v.text ?? '' }));
      continue;
    }
    if (it.name === 'dim') {
      dim = v.kind === 'scalar' ? readDim(v.text) : null;
      if (!dim) diagnostics.push(diag('picture-callout/dim', { word: v.text ?? '' }));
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
      if (e.mark !== undefined) {
        const m = readMark(e.mark);
        if (m) callout.mark = m;
        else diagnostics.push(diag('picture-callout/mark', { word: String(e.mark), text: callout.text }));
      }
      if (e.opacity !== undefined) {
        const o = readOpacity(e.opacity);
        if (o !== null) callout.opacity = o;
        else diagnostics.push(diag('picture-callout/opacity', { word: String(e.opacity), text: callout.text }));
      }
      if (e.color !== undefined) {
        const k = readColor(e.color);
        if (k) callout.color = k;
        else diagnostics.push(diag('picture-callout/color', { word: String(e.color), text: callout.text }));
      }
      if (e.weight !== undefined) {
        const w = readWeight(e.weight);
        if (w) callout.weight = w;
        else diagnostics.push(diag('picture-callout/weight', { word: String(e.weight), text: callout.text }));
      }
      if (e.label !== undefined) {
        const l = readLabel(e.label);
        if (l) callout.label = l;
        else diagnostics.push(diag('picture-callout/label', { word: String(e.label), text: callout.text }));
      }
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
  // The record's mark and opacity are the default; a callout's own value wins.
  for (const c of callouts) {
    if (mark && !c.mark) c.mark = mark;
    if (opacity !== null && c.opacity === undefined) c.opacity = opacity;
    if (color && !c.color) c.color = color;
    if (weight && !c.weight) c.weight = weight;
    if (label && !c.label) c.label = label;
  }
  // Every callout marked `spotlight` is lit (§4.4, owner 2026-12-12): the picture dims once, around all of them.
  for (const c of callouts) {
    if (c.snap && c.spot && c.spot.kind !== 'region') {
      delete c.snap;
      diagnostics.push(diag('picture-callout/snap-point', { text: c.text }));
    }
  }
  return { ok: true, style, ...(dim ? { dim } : {}), callouts, diagnostics };
}

/**
 * The list the page places, from a read span. Only callouts with a spot are drawn, numbered 1..N in the order
 * written, so the badge, the label and the reading order agree (§4.5).
 */
function listHtml(read) {
  const drawn = read.callouts.filter((c) => c.spot);
  if (!drawn.length) return '';
  const model = { v: 1, callouts: drawn.map((c, i) => ({ n: i + 1, spot: spotModel(c.spot), ...(c.spotlight ? { spotlight: true } : {}), ...(c.snap ? { snap: true } : {}), ...(c.mark ? { mark: c.mark } : {}), ...(c.opacity !== undefined && c.opacity !== 100 ? { opacity: c.opacity } : {}), ...(c.color && c.color !== 'accent' ? { color: c.color } : {}), ...(c.weight && c.weight !== 'regular' ? { weight: c.weight } : {}), ...(c.label ? { label: c.label } : {}) })) };
  if (read.style) model.style = read.style;
  // `picture` is the default and writes nothing, so a page that never asked keeps its bytes.
  if (read.dim === 'slide') model.dim = 'slide';
  const items = drawn.map((c, i) => {
    const where = `Callout ${i + 1}, ${placeWords(c.spot)}`;
    const tip = c.detail ? ` title="${escAttr(c.detail)}"` : '';
    const detail = c.detail ? `<span class="picture-callout-detail">${escHtml(c.detail)}</span>` : '';
    // The badge takes the callout's color; the primary is the stylesheet's default, so it writes nothing.
    const tone = c.color && c.color !== 'accent' ? ` data-color="${c.color}"` : '';
    return `<li class="picture-callout" data-n="${i + 1}"${tone} aria-label="${escAttr(`${where}: ${c.text}`)}"${tip}><span class="picture-callout-n" aria-hidden="true"><span class="picture-callout-digit">${i + 1}</span></span><span class="picture-callout-text">${escHtml(c.text)}</span>${detail}</li>`;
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

module.exports = { applyPictureCallouts, readPictureCallouts, listHtml, placeWords, cellName, LIST_CLASS, MODEL_ATTR, STYLES, MARKS, COLORS, WEIGHTS, WEIGHT_SCALE, LABELS, DIMS, OPACITY_MIN, OPACITY_MAX };
