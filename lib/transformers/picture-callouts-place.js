/**
 * picture-callouts-place.js — the PAGE half of callouts on a picture (engineering/decisions/2026-12-09-image-callouts.md).
 *
 * The engine wrote the labels as `<ol class="picture-callouts" data-cartiglio="…">` beside the picture's panel
 * (lib/core/picture-callouts.js). Only the page knows where the panel landed and how its picture is cropped, so this
 * module, after layout: reads the panel's box and fit, steers the crop to keep every callout in view (unless the
 * author set `focus=`), lays the labels out with Cartiglio (leader, chip, or pin + key), positions the real `<li>`
 * labels, and draws the marks as one SVG beside them.
 *
 * TWO HOSTS, ONE MODULE. The runtime requires it (lib/transformers/picture-callouts.js) and hands it the picture's
 * size and pixels, which it reads through a canvas. The CLI export page has no modules: tools/build-cartiglio-bundle.js
 * wraps this file as an IIFE, `lattice.js` stamps the size, ink and snapped ring into the model from the file before
 * the page loads (as it does a `bleed` slide's ink), and then evaluates `placeAll(document)` after layout.
 *
 * THE MODEL IS UNTRUSTED (HARD RULE #22). A `data-*` attribute survives the slide sanitizer, so a deck can forge one.
 * `sanitizeModel` rebuilds it from numbers and closed words only, and the author's words never pass through here:
 * they are the list's own text, escaped by the engine. The SVG this writes is built from numbers alone.
 */

const { CARTIGLIO_CSS, layout, overlaySvg, pickInk, pickStyle, place, sampler, snap, steer } = require('./cartiglio.generated.js');

const LIST = 'ol.picture-callouts[data-cartiglio]';
const ART_CLASS = 'picture-callouts-art';
const STYLE_ID = 'cartiglio-css';
const MAX_CALLOUTS = 12;
const STYLES = ['leader', 'chip', 'pin'];
const COMPOSITIONS = ['clean', 'split', 'full-bleed', 'gallery', 'statement'];
/** Breathing room between the picture and a leader lane, and inside a lane's outer edge. */
const LANE_GAP = 16;
/** The key's distance from the picture's edges. */
const KEY_INSET = 12;

const frac = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
const pick = (v, set) => (set.includes(v) ? v : undefined);

function sanitizeSpot(s) {
  if (!s || typeof s !== 'object') return null;
  if (s.kind === 'point') {
    const x = frac(s.x);
    const y = frac(s.y);
    return x === null || y === null ? null : { kind: 'point', x, y };
  }
  if (s.kind === 'region') {
    const [x0, y0, x1, y1] = [frac(s.x0), frac(s.y0), frac(s.x1), frac(s.y1)];
    if ([x0, y0, x1, y1].includes(null) || x1 <= x0 || y1 <= y0) return null;
    return { kind: 'region', x0, y0, x1, y1 };
  }
  return null;
}

/**
 * The model, rebuilt after every guard: unknown keys are dropped, numbers are clamped, words come from closed sets.
 * @param {string} text  the attribute's value
 * @returns {{style?: string, natural?: {w: number, h: number}, callouts: object[]} | null}
 */
function sanitizeModel(text) {
  let raw;
  try {
    raw = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (raw?.v !== 1 || !Array.isArray(raw.callouts)) return null;
  const callouts = [];
  for (const c of raw.callouts.slice(0, MAX_CALLOUTS)) {
    const spot = c && sanitizeSpot(c.spot);
    if (!spot || !Number.isInteger(c.n) || c.n < 1 || c.n > MAX_CALLOUTS) continue;
    const out = { n: c.n, spot };
    if (c.spotlight === true) out.spotlight = true;
    if (c.snap === true && spot.kind === 'region') out.snap = true;
    const ink = pick(c.ink, ['light', 'dark']);
    if (ink) out.ink = ink;
    const snapped = sanitizeSpot(c.snapped);
    if (snapped && snapped.kind === 'region') out.snapped = snapped;
    callouts.push(out);
  }
  if (!callouts.length) return null;
  const model = { callouts };
  const style = pick(raw.style, STYLES);
  if (style) model.style = style;
  const n = raw.natural;
  if (n && Number.isFinite(n.w) && Number.isFinite(n.h) && n.w > 0 && n.h > 0 && n.w <= 1e5 && n.h <= 1e5) model.natural = { w: n.w, h: n.h };
  return model;
}

/**
 * Ink and snap from a picture's luminance, into a (sanitized) model: the pixel half both hosts share. The CLI runs it
 * in Node before the page loads; the runtime runs it in the page.
 * @param {object} model
 * @param {{w: number, h: number, data: Float32Array|number[]}} luma  lumaOf's output
 */
function readPixels(model, luma) {
  const sample = sampler(luma);
  for (const c of model.callouts) {
    if (c.snap && !c.snapped) {
      const s = snap(luma, c.spot);
      if (s.ok) c.snapped = s.region;
      else c.snapMissed = s.reason;
    }
    if (!c.ink) c.ink = pickInk(sample, c.snapped || c.spot);
  }
  return model;
}

/** CSS's `background-position` along one axis, as a fraction: `50%`, `left`, `0px` (a px offset reads as the start). */
function axisFraction(word) {
  const w = String(word || '').trim();
  if (w.endsWith('%')) return frac(parseFloat(w) / 100) ?? 0.5;
  if (/^-?[\d.]+px$/.test(w)) return 0;
  return { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 }[w] ?? 0.5;
}

function compositionOf(section, panel) {
  const c = section.getAttribute('data-img-composition');
  if (COMPOSITIONS.includes(c)) return c;
  return panel.classList.contains('lattice-bg-left') ? 'split' : 'full-bleed';
}

/** A box in the section's own unscaled pixels: the Studio and the presenter scale slides with a transform. */
function localRect(el, origin, k) {
  const r = el.getBoundingClientRect();
  return { x: (r.left - origin.left) / k, y: (r.top - origin.top) / k, w: r.width / k, h: r.height / k };
}

function ensureStyle(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CARTIGLIO_CSS;
  (doc.head || doc.documentElement).appendChild(style);
}

/**
 * Place one list. Returns what happened, for the Studio's ring and for tests.
 * @param {HTMLOListElement} list
 * @param {{natural?: {w: number, h: number}, luma?: object}} [given]  the runtime's read of the picture
 */
function placeList(list, given = {}) {
  const section = list.closest('section');
  const panel = section?.querySelector(':scope > .lattice-bg');
  const model = sanitizeModel(list.getAttribute('data-cartiglio'));
  const doc = list.ownerDocument;
  section?.querySelector(`:scope > .${ART_CLASS}`)?.remove();
  if (!section || !panel || !model) return null;
  const natural = given.natural || model.natural;
  if (!natural) return null;
  if (given.luma) readPixels(model, given.luma);
  ensureStyle(doc);

  const view = doc.defaultView;
  const origin = section.getBoundingClientRect();
  const k = section.offsetWidth ? origin.width / section.offsetWidth : 1;
  // The picture paints inside the panel's padding and border (a gallery's mat is its border), so the box is the content box.
  const css = view.getComputedStyle(panel);
  const edge = (side) => (parseFloat(css[`border${side}Width`]) || 0) + (parseFloat(css[`padding${side}`]) || 0);
  const outer = localRect(panel, origin, k);
  const box = { x: outer.x + edge('Left'), y: outer.y + edge('Top'), w: outer.w - edge('Left') - edge('Right'), h: outer.h - edge('Top') - edge('Bottom') };
  if (box.w < 1 || box.h < 1) return null;
  const mode = /contain/.test(css.backgroundSize) ? 'contain' : 'cover';
  const spots = model.callouts.map((c) => c.snapped || c.spot);
  let [fx, fy] = String(css.backgroundPosition).split(/\s+/).map(axisFraction);
  // Callouts steer the crop; an author's `focus=` wins (§4.1), and the crop then reports what it hides.
  if (mode === 'cover' && !panel.hasAttribute('data-focus')) {
    const s = steer(natural, box, spots);
    fx = s.focusX;
    fy = s.focusY;
    panel.style.backgroundPosition = `${(fx * 100).toFixed(2)}% ${(fy * 100).toFixed(2)}%`;
  }
  const placement = place(natural, box, { mode, focusX: fx ?? 0.5, focusY: fy ?? 0.5 });

  // Measure each label as it will be set: the list measures in a hidden state, then takes the style it is given.
  list.setAttribute('data-placing', '');
  list.removeAttribute('data-style');
  const items = [...list.children].filter((li) => li.classList.contains('picture-callout'));
  // Clear the last pass first: a set width, an alignment or a hidden label would skew the measure, and a re-place
  // (every resize) must land where the first one did.
  for (const li of items) {
    li.removeAttribute('style');
    li.removeAttribute('data-align');
    li.removeAttribute('data-drawn');
  }
  const byN = new Map(items.map((li) => [Number(li.getAttribute('data-n')), li]));
  const sizes = new Map(items.map((li) => [li, { w: li.offsetWidth, h: li.offsetHeight }]));

  const pad = (side) => parseFloat(view.getComputedStyle(section)[`padding${side}`]) || 0;
  const widest = Math.max(...[...sizes.values()].map((s) => s.w), 0);
  const lanes = [];
  const leftW = box.x - LANE_GAP - pad('Left');
  if (leftW >= widest) lanes.push({ side: 'left', x: pad('Left'), y: box.y, w: leftW, h: box.h });
  const rightX = box.x + box.w + LANE_GAP;
  const rightW = section.offsetWidth - pad('Right') - rightX;
  if (rightW >= widest) lanes.push({ side: 'right', x: rightX, y: box.y, w: rightW, h: box.h });
  const obstacles = [...section.children]
    .filter((el) => el.matches('.image-text, header, footer, .lat-media-caption, .cell-coda') && el.offsetWidth)
    .map((el) => localRect(el, origin, k));

  const callouts = model.callouts
    .filter((c) => byN.has(c.n))
    .map((c) => ({ id: String(c.n), n: c.n, spot: c.snapped || c.spot, ink: c.ink || 'light', label: sizes.get(byN.get(c.n)), spotlight: c.spotlight }));
  const composition = compositionOf(section, panel);
  const style = model.style || pickStyle(composition, callouts.length, lanes.length > 0);
  let out = layout({ placement, composition, callouts, style, lanes, obstacles });
  // A chip carries its own padding and a plate, so a chip is measured as a chip: once the style is known, measure again.
  if (out.style === 'chip') {
    list.setAttribute('data-style', 'chip');
    for (const c of callouts) {
      const li = byN.get(c.n);
      c.label = { w: li.offsetWidth, h: li.offsetHeight };
    }
    out = layout({ placement, composition, callouts, style: 'chip', lanes, obstacles });
  }

  list.removeAttribute('data-placing');
  list.setAttribute('data-style', out.style);
  const set = (el, r) => {
    el.style.left = `${r.x.toFixed(1)}px`;
    el.style.top = `${r.y.toFixed(1)}px`;
    el.style.width = `${r.w.toFixed(1)}px`;
  };
  for (const li of items) {
    li.setAttribute('data-drawn', out.dropped.some((d) => d.id === li.getAttribute('data-n')) ? 'false' : 'true');
  }
  for (const r of out.style === 'chip' ? out.chips : out.style === 'leader' ? out.labels : []) {
    const li = byN.get(r.n);
    if (!li) continue;
    set(li, r);
    if (r.align) li.setAttribute('data-align', r.align);
  }
  if (out.style === 'pin') {
    // The key is a plate inside one of the picture's corners: the one that covers the fewest marks, then no text card.
    list.setAttribute('data-style', 'pin');
    const kw = list.offsetWidth;
    const kh = list.offsetHeight;
    const inset = KEY_INSET;
    const gap = LANE_GAP;
    // Beside or under the picture first, as on charts (§ 4.3), clear of its mat: the key covers nothing there. Then a corner
    // on the picture.
    const corners = [
      { x: outer.x + outer.w + gap, y: box.y + box.h - kh, outside: true },
      { x: outer.x - gap - kw, y: box.y + box.h - kh, outside: true },
      { x: box.x, y: outer.y + outer.h + gap, outside: true },
      { x: box.x + inset, y: box.y + box.h - kh - inset },
      { x: box.x + box.w - kw - inset, y: box.y + box.h - kh - inset },
      { x: box.x + inset, y: box.y + inset },
      { x: box.x + box.w - kw - inset, y: box.y + inset },
    ];
    const hits = (r, s) => r.x < s.x + s.w && s.x < r.x + r.w && r.y < s.y + s.h && s.y < r.y + r.h;
    const marks = out.marks.map((m) => (m.shape === 'ring' ? { x: m.cx - m.r, y: m.cy - m.r, w: 2 * m.r, h: 2 * m.r } : m));
    const slide = { x: pad('Left'), y: pad('Top'), w: section.offsetWidth - pad('Left') - pad('Right'), h: section.offsetHeight - pad('Top') - pad('Bottom') };
    const inside = (r) => r.x >= slide.x && r.y >= slide.y && r.x + r.w <= slide.x + slide.w && r.y + r.h <= slide.y + slide.h;
    const cost = (c) => {
      const r = { x: c.x, y: c.y, w: kw, h: kh };
      if (!inside(r)) return Infinity;
      return marks.filter((m) => hits(r, m)).length * 10 + obstacles.filter((o) => hits(r, o)).length * 100 + (c.outside ? 0 : 1);
    };
    const best = corners.reduce((a, c) => (cost(c) < cost(a) ? c : a));
    list.style.setProperty('--picture-callouts-key-x', `${best.x.toFixed(1)}px`);
    list.style.setProperty('--picture-callouts-key-y', `${best.y.toFixed(1)}px`);
  } else {
    list.style.removeProperty('--picture-callouts-key-x');
    list.style.removeProperty('--picture-callouts-key-y');
  }

  const art = doc.createElement('div');
  art.className = ART_CLASS;
  art.setAttribute('aria-hidden', 'true');
  // Numbers only: overlaySvg writes no text an author typed (the badge digits are the model's integers).
  art.innerHTML = overlaySvg(out, { width: section.offsetWidth, height: section.offsetHeight, idPrefix: `pc${[...doc.querySelectorAll(LIST)].indexOf(list)}`, ariaHidden: true });
  list.after(art);
  list.setAttribute('data-placed', out.style);
  return { style: out.style, dropped: out.dropped, clipped: out.clipped, fallback: out.fallback, snapMissed: model.callouts.filter((c) => c.snapMissed).map((c) => c.n) };
}

/** Place every list in a document or a subtree. Synchronous: the export page calls it after layout. */
function placeAll(root, sizeOf) {
  let n = 0;
  for (const list of root.querySelectorAll(LIST)) if (placeList(list, sizeOf ? sizeOf(list) : undefined)) n++;
  return n;
}

module.exports = { placeAll, placeList, readPixels, sanitizeModel, axisFraction, LIST, ART_CLASS };
