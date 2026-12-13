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

const { firstCssUrl } = require('../core/css-url');
const { busyness, CARTIGLIO_CSS, gridSvg, layout, MARK_STYLES, markBounds, overlaySvg, pickInk, pickStyle, place, sampler, snap, steer, TEXTURE_MAX, textureOf } = require('@laticent/cartiglio');
// THE TWO PATHS FOR LEADERS. Cartiglio's fixed templates draw on this thread, in microseconds, and most slides keep
// them. When they tangle (two leaders cross or share a run, or one runs through another mark or a label), Trama's
// fixed-positions router draws every leader between fixed boxes, the router the graph charts use (the runtime already
// bundles Trama, so this is the same copy). It costs milliseconds, so it runs in a worker (`routeWorker`, built from
// the kernel's source as the graph pipeline's live layout is): the slide shows the templates' lines meanwhile, the
// list carries `data-routing` and no `data-placed`, and when the answer lands the list is placed again, from the
// answer kept here by its call. A list placed again since asks with other arguments, so a late answer never paints
// over newer content. No worker, a worker error or a missed deadline: the answer is null and the slide takes pins.
const { graphLayoutKernel, routeWorker } = require('@laticent/trama');

/** Answers by call (`JSON.stringify` of the router's arguments), newest last, for the life of the page. */
const ROUTES = new Map();
const ROUTES_KEPT = 64;
/** Calls posted and not yet answered, by key: the lists waiting on each. */
const ASKED = new Map();
const WORKERS = new WeakMap();

function keep(key, geo) {
  ROUTES.delete(key);
  ROUTES.set(key, geo);
  while (ROUTES.size > ROUTES_KEPT) ROUTES.delete(ROUTES.keys().next().value);
}

/** The page's route worker, started on first need; null where none can start. */
function workerOf(doc) {
  const view = doc.defaultView;
  if (!view) return null;
  if (!WORKERS.has(view)) WORKERS.set(view, routeWorker(view, graphLayoutKernel));
  const w = WORKERS.get(view);
  return w && !w.dead ? w : null;
}

/**
 * The router a layout gets: the answer kept for this call, else undefined (Cartiglio keeps the templates' lines and
 * names the call in `out.routing`, which `finish` posts); null at once when no worker can answer.
 */
function routerFor(doc) {
  return {
    route(...args) {
      const key = JSON.stringify(args);
      if (ROUTES.has(key)) return ROUTES.get(key);
      return workerOf(doc) ? undefined : null;
    },
  };
}

/** Ask the worker for `args`, and place `list` again once it answers. */
function ask(list, args) {
  const key = JSON.stringify(args);
  list.__pcAsked = key;
  const waiting = ASKED.get(key);
  if (waiting) {
    waiting.add(list);
    return;
  }
  const w = workerOf(list.ownerDocument);
  ASKED.set(key, new Set([list]));
  const answered = (geo) => {
    keep(key, geo);
    const lists = ASKED.get(key) || new Set();
    ASKED.delete(key);
    for (const l of lists) {
      // Placed again since with other arguments, or gone: that pass asked its own question.
      if (!l.isConnected || l.__pcAsked !== key) continue;
      try {
        placeList(l, l.__pcGiven || {});
      } catch (_e) {
        unroute(l); // the next pass places it; until then nothing waits on an answer already given
      }
    }
  };
  if (!w) answered(null);
  else w.route(args).then(answered, () => answered(null));
}

const LIST = 'ol.picture-callouts[data-cartiglio]';
const ART_CLASS = 'picture-callouts-art';
const GRID_CLASS = 'picture-callouts-grid';
const STYLE_ID = 'cartiglio-css';
const MAX_CALLOUTS = 12;
const STYLES = ['leader', 'chip', 'pin'];
const COMPOSITIONS = ['clean', 'split', 'full-bleed', 'gallery', 'statement'];
/** A callout's weight and label look, as the engine writes them (lib/core/picture-callouts.js WEIGHTS, LABELS). */
const WEIGHT_SCALE = { fine: 0.7, bold: 1.4 };
const LABELS = ['plate', 'plain', 'tag'];
/** A callout's color, as the engine writes it (lib/core/picture-callouts.js COLORS). Unset is the theme's primary. */
const COLORS = ['accent', ...Array.from({ length: 12 }, (_, i) => `cat-${i + 1}`)];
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
    const mark = pick(c.mark, MARK_STYLES);
    if (mark) out.mark = mark;
    const color = pick(c.color, COLORS);
    if (color) out.color = color;
    const weight = pick(c.weight, Object.keys(WEIGHT_SCALE));
    if (weight) out.weight = weight;
    const label = pick(c.label, LABELS);
    if (label) out.label = label;
    // A whole percent, 10 to 100, as the engine wrote it; anything else draws at full strength.
    if (Number.isInteger(c.opacity) && c.opacity >= 10 && c.opacity < 100) out.opacity = c.opacity;
    const ink = pick(c.ink, ['light', 'dark']);
    if (ink) out.ink = ink;
    const snapped = sanitizeSpot(c.snapped);
    if (snapped && snapped.kind === 'region') out.snapped = snapped;
    callouts.push(out);
  }
  if (!callouts.length) return null;
  const model = { callouts };
  const texture = readTexture(raw.texture);
  if (texture) model.texture = texture;
  const style = pick(raw.style, STYLES);
  if (style) model.style = style;
  // The engine writes `dim` only for `slide`; `picture`, the default, is the key's absence.
  if (raw.dim === 'slide') model.dim = 'slide';
  const n = raw.natural;
  if (n && Number.isFinite(n.w) && Number.isFinite(n.h) && n.w > 0 && n.h > 0 && n.w <= 1e5 && n.h <= 1e5) model.natural = { w: n.w, h: n.h };
  return model;
}

/** A picture's texture as the model carries it, `cols:rows:digits` (Cartiglio `textureOf`), or null. */
function readTexture(v) {
  const parts = typeof v === 'string' ? v.split(':') : [];
  if (parts.length !== 3) return null;
  const cols = Number(parts[0]);
  const rows = Number(parts[1]);
  const digits = [...parts[2]];
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cols > TEXTURE_MAX || rows > TEXTURE_MAX) return null;
  if (digits.length !== cols * rows || !digits.every((d) => d >= '0' && d <= '9')) return null;
  return { cols, rows, cells: digits.map(Number) };
}
const writeTexture = (t) => `${t.cols}:${t.rows}:${t.cells.join('')}`;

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
  // How busy the picture is, cell by cell, so a chip and a key go where they cover the least.
  if (!model.texture) model.texture = textureOf(luma, 32);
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

/*
 * PLACEMENT IS PHASED. Each label's size and each panel's box come from layout, so a read after a write costs the page
 * a layout flush. One list at a time, as the first build did, flushed about 3 times a list (13 on the demo deck's 4)
 * and did it again on every `resize` event. Here every list does its writes, then every list does its reads, so a pass
 * costs 3 flushes however many lists the page carries: the first measure, the chip measure, the key measure. Each
 * phase below only writes or only reads the document; the layout math between them is pure.
 */

/** Phase 1, writes only: clear the last pass and put each list in its measuring state. A job, or null to skip. */
function begin(list, given, index) {
  const section = list.closest('section');
  const panel = section?.querySelector(':scope > .lattice-bg');
  const model = sanitizeModel(list.getAttribute('data-cartiglio'));
  const doc = list.ownerDocument;
  // The marks stay until this pass knows what to draw: a pass that draws the same marks writes nothing (`finish`).
  const art = section?.querySelector(`:scope > .${ART_CLASS}`) || null;
  if (!section || !panel || !model) {
    art?.remove();
    return null;
  }
  const natural = given.natural || model.natural;
  if (!natural) {
    art?.remove();
    return null;
  }
  if (given.luma) readPixels(model, given.luma);
  ensureStyle(doc);
  // Measure each label as it will be set: the list measures in a hidden state, then takes the style it is given.
  const priorStyle = list.getAttribute('data-style');
  list.setAttribute('data-placing', '');
  list.removeAttribute('data-style');
  const items = [...list.children].filter((li) => li.classList.contains('picture-callout'));
  // Clear the last pass first: a set width, an alignment or a hidden label would skew the measure, and a re-place
  // (every resize) must land where the first one did. What it was is kept, for a pass that measures nothing.
  const prior = items.map((li) => ['style', 'data-align', 'data-drawn'].map((a) => li.getAttribute(a)));
  for (const li of items) {
    li.removeAttribute('style');
    li.removeAttribute('data-align');
    li.removeAttribute('data-drawn');
  }
  // How each label sets its words (`label=`), from the sanitized model, before anything is measured: a plate or a tag
  // is wider than plain words. Plain is the default (owner, 2026-12-12: a label beside a picture sits on the slide's own
  // ground and needs no box). The key keeps its plate, since it may sit on the picture, unless every entry asked for
  // the same look.
  const looks = new Map(model.callouts.map((c) => [c.n, c.label || 'plain']));
  for (const li of items) {
    const look = looks.get(Number(li.getAttribute('data-n'))) || 'plain';
    if (li.getAttribute('data-look') !== look) li.setAttribute('data-look', look);
  }
  const asked = model.callouts.map((c) => c.label);
  const listLook = asked.length && asked.every((l) => l && l === asked[0]) ? asked[0] : 'plate';
  if (list.getAttribute('data-look') !== listLook) list.setAttribute('data-look', listLook);
  // What the runtime read of the picture, for the pass a worker's answer starts.
  list.__pcGiven = given;
  return { list, section, panel, model, natural, doc, items, index, priorStyle, prior, art };
}

/**
 * Reads only: where a panel's picture paints, in the section's own unscaled pixels. The picture paints inside the
 * panel's padding and border (a gallery's mat is its border), so the box is the content box. The callouts and the
 * author grid both read it here, so the grid's cells are the cells the callouts were placed by.
 */
function panelGeometry(section, panel) {
  const view = section.ownerDocument.defaultView;
  const origin = section.getBoundingClientRect();
  const k = section.offsetWidth ? origin.width / section.offsetWidth : 1;
  const css = view.getComputedStyle(panel);
  const edge = (side) => (parseFloat(css[`border${side}Width`]) || 0) + (parseFloat(css[`padding${side}`]) || 0);
  const outer = localRect(panel, origin, k);
  const box = { x: outer.x + edge('Left'), y: outer.y + edge('Top'), w: outer.w - edge('Left') - edge('Right'), h: outer.h - edge('Top') - edge('Bottom') };
  const mode = /contain/.test(css.backgroundSize) ? 'contain' : 'cover';
  const [fx, fy] = String(css.backgroundPosition).split(/\s+/).map(axisFraction);
  // The content box's corner: the panel's own radius, less the border and padding inside it (a split panel is rounded).
  const radius = Math.max(0, (parseFloat(css.borderTopLeftRadius) || 0) - edge('Left'));
  return { view, origin, k, outer, box, mode, fx, fy, radius };
}

/**
 * A label's size, in the section's unscaled pixels, rounded UP. `offsetWidth` rounds to the nearest pixel, so a label
 * 99.4px wide was set at 99px and wrapped its last word onto a second line, over the label below it.
 */
function labelSize(li, k) {
  const r = li.getBoundingClientRect();
  return { w: Math.ceil(r.width / k), h: Math.ceil(r.height / k) };
}

/** Whether a box paints nothing of its own: no background, no border, no shadow. */
function bare(view, el) {
  const cs = view.getComputedStyle(el);
  const clear = (c) => c === 'transparent' || c.endsWith(', 0)') || c.endsWith('/ 0)');
  return clear(cs.backgroundColor) && cs.backgroundImage === 'none' && cs.boxShadow === 'none' && !(parseFloat(cs.borderTopWidth) > 0);
}

/** Phase 2, reads only: the boxes, the fit and every label's size. Then the layout, which is pure. False to skip. */
function measure(job) {
  const { section, panel, model, natural, items } = job;
  const g = panelGeometry(section, panel);
  const { view, origin, k, outer, box, mode } = g;
  if (box.w < 1 || box.h < 1) return false;
  const spots = model.callouts.map((c) => c.snapped || c.spot);
  let { fx, fy } = g;
  // Callouts steer the crop; an author's `focus=` wins (§4.1), and the crop then reports what it hides. The new position
  // is written in phase 4: it repaints the panel and moves no box.
  if (mode === 'cover' && !panel.hasAttribute('data-focus')) {
    const s = steer(natural, box, spots);
    fx = s.focusX;
    fy = s.focusY;
    job.backgroundPosition = `${(fx * 100).toFixed(2)}% ${(fy * 100).toFixed(2)}%`;
  }
  const placement = place(natural, box, { mode, focusX: fx ?? 0.5, focusY: fy ?? 0.5 });

  const byN = new Map(items.map((li) => [Number(li.getAttribute('data-n')), li]));
  const sizes = new Map(items.map((li) => [li, labelSize(li, k)]));
  const sectionCss = view.getComputedStyle(section);
  const pad = (side) => parseFloat(sectionCss[`padding${side}`]) || 0;
  const widest = Math.max(...[...sizes.values()].map((s) => s.w), 0);
  const lanes = [];
  const leftW = box.x - LANE_GAP - pad('Left');
  if (leftW >= widest) lanes.push({ side: 'left', x: pad('Left'), y: box.y, w: leftW, h: box.h });
  const rightX = box.x + box.w + LANE_GAP;
  const rightW = section.offsetWidth - pad('Right') - rightX;
  if (rightW >= widest) lanes.push({ side: 'right', x: rightX, y: box.y, w: rightW, h: box.h });
  // The slide's words. A text card with a backing is one block; one with none (a split slide's text column) is only
  // its words, so a label or a key may use the empty part of the column.
  const obstacles = [...section.children]
    .filter((el) => el.matches('.image-text, header, footer, .lat-media-caption, .cell-coda') && el.offsetWidth)
    .flatMap((el) => (el.matches('.image-text') && bare(view, el) ? [...el.children].filter((c) => c.offsetWidth) : [el]))
    .map((el) => localRect(el, origin, k));
  const size = { w: section.offsetWidth, h: section.offsetHeight };
  const slide = { x: pad('Left'), y: pad('Top'), w: size.w - pad('Left') - pad('Right'), h: size.h - pad('Top') - pad('Bottom') };

  const callouts = model.callouts
    .filter((c) => byN.has(c.n))
    .map((c) => ({ id: String(c.n), n: c.n, spot: c.snapped || c.spot, ink: c.ink || 'light', label: sizes.get(byN.get(c.n)), spotlight: c.spotlight, mark: c.mark, opacity: c.opacity ? c.opacity / 100 : 1, tone: c.color || 'accent', weight: WEIGHT_SCALE[c.weight] || 1 }));
  const composition = compositionOf(section, panel);
  const style = model.style || pickStyle(composition, callouts.length, lanes.length > 0);
  // Lines run anywhere on the slide, never off it: a split panel's edge is the slide's.
  const bounds = { x: 0, y: 0, w: size.w, h: size.h };
  const scene = { placement, composition, callouts, lanes, obstacles, bounds, safe: slide, router: routerFor(job.doc), ...(model.texture ? { texture: model.texture } : {}) };
  // What `dim=picture` darkens: the picture as it paints, so a contain fit's bars stay clear, with the panel's corner.
  const d = placement.drawn;
  const dx = Math.max(box.x, d.x);
  const dy = Math.max(box.y, d.y);
  const dimBox = { x: dx, y: dy, w: Math.max(0, Math.min(box.x + box.w, d.x + d.w) - dx), h: Math.max(0, Math.min(box.y + box.h, d.y + d.h) - dy), r: g.radius };
  Object.assign(job, { k, outer, box, dimBox, byN, scene, size, slide, out: layout({ ...scene, style }) });
  return true;
}

/** A chip carries its own padding and a plate, so a chip is measured as a chip: once the style is known, measure again. True. */
function remeasureChips(job) {
  if (job.out.style !== 'chip') return true;
  for (const c of job.scene.callouts) {
    const li = job.byN.get(c.n);
    c.label = labelSize(li, job.k);
  }
  job.out = layout({ ...job.scene, style: 'chip' });
  return true;
}

/** Phase 4, writes only: the crop, the labels and the list's style. */
function setLabels(job) {
  const { list, panel, items, byN, out } = job;
  if (job.backgroundPosition) panel.style.backgroundPosition = job.backgroundPosition;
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
}

/** Phase 5, reads only: a pin's key is a plate inside one of the picture's corners, the one that covers the fewest marks, then no text card. */
function pickKeyCorner(job) {
  if (job.out.style !== 'pin') return;
  const { list, outer, box, out, slide } = job;
  const kw = list.offsetWidth;
  const kh = list.offsetHeight;
  const inset = KEY_INSET;
  const gap = LANE_GAP;
  // Beside, under or over the picture first, as on charts (§ 4.3), clear of its mat: the key covers nothing there. A key
  // beside the picture moves in toward it as far as the slide's edge asks, never onto the mat. Then a corner on the
  // picture, the flattest first: a key never sits on a screenshot's words when a quieter corner is free.
  const right = Math.min(outer.x + outer.w + gap, slide.x + slide.w - kw);
  const left = Math.max(outer.x - gap - kw, slide.x);
  const corners = [];
  // Under the slide's own words, aligned with them, when they stand beside the picture with room below: the key then
  // reads as part of the text column. First, so it wins a tie.
  for (const side of ['left', 'right']) {
    const words = job.scene.obstacles.filter((o) => (side === 'left' ? o.x + o.w <= outer.x : o.x >= outer.x + outer.w));
    if (!words.length) continue;
    const x = side === 'left' ? Math.min(...words.map((o) => o.x)) : Math.max(...words.map((o) => o.x + o.w)) - kw;
    corners.push({ x, y: Math.max(...words.map((o) => o.y + o.h)) + 2 * gap, outside: true });
  }
  // Level with the picture's foot or its head, and never flush with the slide's own edge (a split panel runs edge to edge).
  for (const y of [Math.min(box.y + box.h - kh, slide.y + slide.h - kh - inset), Math.max(box.y, slide.y + inset)]) {
    if (right >= outer.x + outer.w + 4) corners.push({ x: right, y, outside: true });
    if (left + kw <= outer.x - 4) corners.push({ x: left, y, outside: true });
  }
  corners.push(
    { x: box.x, y: outer.y + outer.h + gap, outside: true },
    { x: box.x, y: outer.y - gap - kh, outside: true },
    { x: box.x + inset, y: box.y + box.h - kh - inset },
    { x: box.x + box.w - kw - inset, y: box.y + box.h - kh - inset },
    { x: box.x + inset, y: box.y + inset },
    { x: box.x + box.w - kw - inset, y: box.y + inset },
  );
  const texture = job.model.texture;
  const hits = (r, s) => r.x < s.x + s.w && s.x < r.x + r.w && r.y < s.y + s.h && s.y < r.y + r.h;
  const marks = out.marks.map(markBounds);
  const obstacles = job.scene.obstacles;
  const inside = (r) => r.x >= slide.x && r.y >= slide.y && r.x + r.w <= slide.x + slide.w && r.y + r.h <= slide.y + slide.h;
  const cost = (c) => {
    const r = { x: c.x, y: c.y, w: kw, h: kh };
    if (!inside(r)) return Infinity;
    const busy = c.outside || !texture ? 0 : busyness(texture, job.scene.placement, r) * 5;
    return marks.filter((m) => hits(r, m)).length * 10 + obstacles.filter((o) => hits(r, o)).length * 100 + (c.outside ? 0 : 1) + busy;
  };
  job.key = corners.reduce((a, c) => (cost(c) < cost(a) ? c : a));
}

/** Phase 6, writes only: the key's corner, the marks, and the list marked placed. */
function finish(job) {
  const { list, out, size, index, model } = job;
  if (job.key) {
    list.style.setProperty('--picture-callouts-key-x', `${job.key.x.toFixed(1)}px`);
    list.style.setProperty('--picture-callouts-key-y', `${job.key.y.toFixed(1)}px`);
  } else {
    list.style.removeProperty('--picture-callouts-key-x');
    list.style.removeProperty('--picture-callouts-key-y');
  }
  // Numbers only: overlaySvg writes no text an author typed (the badge digits are the model's integers).
  // The drawing goes BEFORE the labels, on the same plane: a label, a chip or the key paints over the marks, the leaders
  // and a spotlight's dim, so a label is never darkened, wherever it sits (owner, 2026-12-12).
  // A spotlight dims the photo alone unless the author asked for the whole slide (`dim=slide`).
  const dim = model.dim === 'slide' ? undefined : job.dimBox;
  setOverlay(job.art, list, ART_CLASS, overlaySvg(out, { width: size.w, height: size.h, idPrefix: `pc${index}`, ariaHidden: true, dim }), undefined, 'before');
  if (out.routing) {
    // The templates' lines stand in while the worker routes: not placed yet, so no capture takes them.
    list.removeAttribute('data-placed');
    list.setAttribute('data-routing', '');
    ask(list, out.routing);
  } else {
    list.__pcAsked = null;
    list.removeAttribute('data-routing');
    list.setAttribute('data-placed', out.style);
  }
  return { style: out.style, routed: !!out.routed, routing: !!out.routing, dropped: out.dropped, clipped: out.clipped, fallback: out.fallback, snapMissed: model.callouts.filter((c) => c.snapMissed).map((c) => c.n) };
}

/**
 * Put an overlay (the marks, or the author grid) after `anchor`, unless the one there was built from the same markup.
 * A pass that draws what is already drawn then writes no node, so the runtime's mutation observer, which re-runs the
 * content passes on any node added or removed, is not fed by the pass it scheduled: replacing the overlay every
 * pass redrew it about six times a second, forever, on an idle slide.
 * @returns {Element} the overlay in the document
 */
function setOverlay(existing, anchor, className, markup, style, place = 'after') {
  // Before: anywhere earlier in the anchor's parent, so it paints under it. The grid (drawGrids) sits between the art and
  // its list, and a strict next-sibling test would redraw the art, then the grid, on every pass.
  const placed =
    existing?.isConnected &&
    (place === 'before'
      ? existing.parentElement === anchor.parentElement && Boolean(existing.compareDocumentPosition(anchor) & 4) // DOCUMENT_POSITION_FOLLOWING
      : existing.previousElementSibling === anchor);
  if (existing && existing.__latticeOverlay === markup && placed) return existing;
  existing?.remove();
  const el = anchor.ownerDocument.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  if (style) el.setAttribute('style', style);
  el.innerHTML = markup;
  el.__latticeOverlay = markup;
  if (place === 'before') anchor.before(el);
  else anchor.after(el);
  return el;
}

/**
 * A list no answer is coming for leaves the routing state, so nothing (the CLI's wait before a capture, a spec) waits on
 * it: a placing pass that threw, or a re-place after the worker answered that threw. It is left unplaced, as any pass
 * that placed nothing leaves it.
 */
function unroute(list) {
  list.__pcAsked = null;
  list.removeAttribute('data-routing');
}

/** A job that measured nothing to place (a panel with no box, or a throw) leaves its list as the last pass left it, less its marks. */
function abandon(job) {
  unroute(job.list);
  job.art?.remove();
  job.list.removeAttribute('data-placing');
  if (job.priorStyle !== null) job.list.setAttribute('data-style', job.priorStyle);
  for (const [i, li] of job.items.entries()) {
    for (const [j, a] of ['style', 'data-align', 'data-drawn'].entries()) {
      const v = job.prior[i][j];
      if (v === null) li.removeAttribute(a);
      else li.setAttribute(a, v);
    }
  }
}

/**
 * Place lists in one phased pass (writes, then reads, then writes; see above).
 * @param {Array<[HTMLOListElement, object]>} entries  each list with the runtime's read of its picture, or `{}`
 * @returns {Array<object|null>}  what happened to each list, in order: null when it was not placed
 */
function placeLists(entries) {
  const all = entries.length ? [...entries[0][0].ownerDocument.querySelectorAll(LIST)] : [];
  const jobs = entries.map(([list, given]) => begin(list, given || {}, all.indexOf(list)));
  const live = jobs.filter(Boolean);
  // One list that throws must not leave every other list hidden in its measuring state: it is abandoned, the rest are
  // placed, and the first error is thrown at the end.
  let failure = null;
  const guard = (fn) => (job) => {
    try {
      return fn(job);
    } catch (err) {
      failure ??= err;
      return false;
    }
  };
  let measured = live.filter(guard(measure));
  for (const job of measured) if (job.out.style === 'chip') job.list.setAttribute('data-style', 'chip');
  measured = measured.filter(guard(remeasureChips));
  measured = measured.filter(guard((job) => (setLabels(job) ?? true)));
  measured = measured.filter(guard((job) => (pickKeyCorner(job) ?? true)));
  const results = new Map();
  measured = measured.filter(guard((job) => results.set(job, finish(job))));
  for (const job of live) if (!measured.includes(job)) abandon(job);
  if (failure) throw failure;
  return jobs.map((job) => (job && results.get(job)) || null);
}

/**
 * Place one list. Returns what happened, for the Studio's ring and for tests.
 * @param {HTMLOListElement} list
 * @param {{natural?: {w: number, h: number}, luma?: object}} [given]  the runtime's read of the picture
 */
function placeList(list, given = {}) {
  return placeLists([[list, given]])[0];
}

/** Place every list in a document or a subtree, in one phased pass. Synchronous: the export page calls it after layout. */
function placeAll(root, sizeOf) {
  const lists = [...root.querySelectorAll(LIST)];
  return placeLists(lists.map((list) => [list, sizeOf ? sizeOf(list) : undefined])).filter(Boolean).length;
}

/*
 * THE AUTHOR GRID (§ 4.6). Authors cannot guess which cell is `C3`, so a host that asks for it (the Studio's "Show
 * callout grid", the CLI's `--grid`) lays the A1–H8 grid over every picture a slide places, callouts or not, cut by
 * the same geometry the callouts were placed with, so the cell an author reads is the cell the address means. Run it
 * after placing: a steered crop is then in the panel's style.
 */

/** The natural size of each picture, by address, for the life of the page: the browser decoded it already. */
const naturalByUrl = new Map();
function naturalOf(doc, url) {
  if (!naturalByUrl.has(url)) {
    naturalByUrl.set(
      url,
      new Promise((resolve) => {
        const img = new (doc.defaultView.Image)();
        img.onload = () => resolve(img.naturalWidth && img.naturalHeight ? { w: img.naturalWidth, h: img.naturalHeight } : null);
        img.onerror = () => resolve(null);
        img.src = url;
      }),
    );
  }
  return naturalByUrl.get(url);
}

/** Remove every author grid under `root`. */
function clearGrids(root) {
  for (const g of root.querySelectorAll(`section > .${GRID_CLASS}`)) g.remove();
}

/**
 * Draw the author grid over every picture panel under `root`, replacing any grid already there. Resolves to the
 * number drawn. Reads every panel first, then writes, as a placement pass does.
 */
async function drawGrids(root, sizeOf) {
  const doc = root.ownerDocument || root;
  const panels = [...root.querySelectorAll('section > .lattice-bg')];
  // The panel's own picture, read as the runtime reads it (lib/transformers/picture-callouts.js `panelUrl`). A host that
  // already read the picture (the runtime) hands its size over, so the picture is fetched once.
  const urls = panels.map((panel) => firstCssUrl(panel.getAttribute('style') || ''));
  const naturals = await Promise.all(urls.map((u) => (!u ? null : sizeOf ? sizeOf(u) : naturalOf(doc, u))));
  const jobs = [];
  panels.forEach((panel, i) => {
    const section = panel.parentElement;
    if (!naturals[i] || !section) return;
    const g = panelGeometry(section, panel);
    if (g.box.w < 1 || g.box.h < 1) return;
    const placement = place(naturals[i], g.box, { mode: g.mode, focusX: g.fx ?? 0.5, focusY: g.fy ?? 0.5 });
    jobs.push({ panel, placement, size: { w: section.offsetWidth, h: section.offsetHeight }, i });
  });
  if (jobs.length) ensureStyle(doc);
  const drawn = new Set();
  for (const { panel, placement, size, i } of jobs) {
    const section = panel.parentElement;
    // Over the picture and its marks (a spotlight's dim must not hide a cell's name), and under the slide's words,
    // which come later in source. Positioned inline, not in the engine's sheet: the export trims rules for classes its
    // page has not drawn yet, and an unpositioned grid would join the section's flow and move the picture it measured.
    // Numbers, letters A–H and digits 1–8 only: gridSvg writes no text an author typed.
    const el = setOverlay(
      section.querySelector(`:scope > .${GRID_CLASS}`),
      section.querySelector(`:scope > .${ART_CLASS}`) || panel,
      GRID_CLASS,
      gridSvg(placement, { width: size.w, height: size.h, idPrefix: `pg${i}` }),
      'position:absolute;inset:0;pointer-events:none;z-index:var(--z-content)',
    );
    drawn.add(el);
  }
  // A grid whose picture is gone, or no longer reads, goes with it.
  for (const g of root.querySelectorAll(`section > .${GRID_CLASS}`)) if (!drawn.has(g)) g.remove();
  return jobs.length;
}

module.exports = { writeTexture, readTexture, placeAll, placeList, placeLists, drawGrids, clearGrids, readPixels, sanitizeModel, axisFraction, LIST, ART_CLASS, GRID_CLASS, _routing: { ask, abandon } };
