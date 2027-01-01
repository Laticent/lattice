/**
 * Image aspect classification — the shared brain for the adaptive `image`
 * layout. An author hands us an arbitrary rectangle (phone crop, scan, portrait
 * photo, panorama); unlike every other layout, we don't control the content's
 * shape. So the treatment is RESOLVED from two axes:
 *
 *   1. the image's own aspect (this module) — measured in the browser, then
 *      bucketed here;
 *   2. the deck size in use (`data-orientation`) — stamped by the slide pipeline.
 *
 * This module is the axis-1 half: a pure `width,height → bucket` classifier
 * (no DOM, no fs — safe in Node AND the browser). CSS then resolves the
 * composition from `[data-img-bucket] × [data-orientation]`, with an explicit
 * author variant overriding. Clean (contain on a matte) is the floor: the one
 * composition that is safe for ANY rectangle, so an unbucketed or unreadable
 * image still lands somewhere boardroom-ready.
 *
 * See engineering/decisions/2026-06-19-adaptive-image.md.
 */

// Bucket thresholds on aspect = width / height. Boundaries chosen so a bucket
// names the shape an author would recognize, and so each maps to a composition
// that flatters it (see the resolution table in the decision doc / CSS):
//   pano   ≥ 2.00  — cinematic / panorama; wants a full-width band
//   wide   1.30..2 — landscape photo; fills a landscape canvas, tops a portrait one
//   square 0.77..1.30 — squarish; reverent frame reads at any size
//   tall   0.50..0.77 — portrait photo; wants a full-height column
//   column < 0.50   — very tall / strip; letterbox or a slim column
const BUCKETS = Object.freeze([
  { name: 'pano',   min: 2.0,  max: Infinity },
  { name: 'wide',   min: 1.3,  max: 2.0 },
  { name: 'square', min: 0.77, max: 1.3 },
  { name: 'tall',   min: 0.5,  max: 0.77 },
  { name: 'column', min: 0,    max: 0.5 },
]);

const BUCKET_NAMES = Object.freeze(BUCKETS.map((b) => b.name));

// CSS px in one of each unit an SVG may state its size in. An SVG shown as a picture stands alone, so its `em` and `rem` are
// the browser's 16 px. `%` and the units that need a font's own measure (`ex`, `ch`) are not here: they are no size of the file's own.
const PX_PER_UNIT = Object.freeze({ '': 1, px: 1, em: 16, rem: 16, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 });

function svgLength(value) {
  const m = /^\+?(\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?([a-z]*)$/i.exec(String(value ?? '').trim());
  const unit = m ? PX_PER_UNIT[m[3].toLowerCase()] : undefined;
  return unit === undefined ? NaN : Number(m[1] + (m[2] || '')) * unit;
}

const SVG_NAME = /<(?:[\w.-]{1,32}:)?svg(?=[\s/>])/iy; // `<svg` or, with its namespace spelled out, `<svg:svg`

/** Where the name of the first `<svg` that is markup ends, or -1: one inside a comment is not the drawing. */
function afterSvgName(text) {
  for (let at = text.indexOf('<'); at >= 0; at = text.indexOf('<', at)) {
    SVG_NAME.lastIndex = at;
    if (SVG_NAME.test(text)) return SVG_NAME.lastIndex;
    const comment = text.startsWith('<!--', at);
    at = comment ? text.indexOf('-->', at + 4) : at + 1;
    if (at < 0) return -1;
  }
  return -1;
}

// One attribute, its value quoted either way or bare. A `>` inside quotes is part of the value, so it does not end the tag.
const ATTRIBUTE = /[\s/]*([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'][^\s>]*)))?/y;

/** The attributes of the first `<svg …>` tag, by lower-case name, or null when there is none. */
function svgRootAttributes(text) {
  const from = afterSvgName(text);
  if (from < 0) return null;
  const attrs = new Map();
  ATTRIBUTE.lastIndex = from;
  for (let m = ATTRIBUTE.exec(text); m; m = ATTRIBUTE.exec(text)) {
    const name = m[1].toLowerCase();
    if (!attrs.has(name)) attrs.set(name, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/**
 * An SVG's own `{w,h}`, exactly as the file states it: its `width` and `height`, else the last two numbers of its `viewBox`.
 * Never rounded, and never asked of a browser: for an SVG with no size, each browser works one out in whole pixels, and not
 * the same one (800 x 500 is 300 x 188 in Firefox and 240 x 150 in Chromium, #4887).
 *
 * Pure and fs-free, so it is the ONE parser: the command line reads files through it (image-dimensions.js), the live page an
 * SVG it fetched (measure-kit.js), and `scene` its inline poster.
 * @param {string} svg  an `<svg …>` tag, or any string that contains one
 * @returns {{w:number,h:number}|null}  the size, or null when the file states none
 */
function aspectFromSvgTag(svg) {
  const attrs = typeof svg === 'string' ? svgRootAttributes(svg) : null;
  if (!attrs) return null;
  let w = svgLength(attrs.get('width'));
  let h = svgLength(attrs.get('height'));
  if (!(w > 0 && h > 0)) {
    // "min-x min-y width height", separated by white space, a comma, or both.
    const box = (attrs.get('viewbox') || '').trim().split(/[\s,]+/).map(Number);
    if (box.length === 4) [, , w, h] = box;
  }
  return w > 0 && h > 0 && Number.isFinite(w / h) ? { w, h } : null;
}

/**
 * Classify an image's pixel size into an aspect bucket.
 * @param {number} width   intrinsic width  (px)
 * @param {number} height  intrinsic height (px)
 * @returns {string|null} bucket name, or null if the size is unusable (≤0 /
 *   non-finite) — caller falls back to the Clean floor.
 */
function bucketForAspect(width, height) {
  const w = Number(width), h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const aspect = w / h;
  // `min` exclusive, `max` inclusive — except the open-topped `pano` (max
  // Infinity) and the floor `column` (min 0 inclusive of any positive ratio).
  for (const b of BUCKETS) {
    if (b.min === 0 ? aspect <= b.max : (aspect > b.min && aspect <= b.max)) return b.name;
  }
  return 'square'; // unreachable (ranges cover (0, ∞)); defensive
}

// ── Axis-2 resolution: (bucket × deck orientation) → composition ─────────────
// RISK-GATED, with Clean as the standing default. The author's photo is content
// we can't see, so the auto-resolver only ever reaches for a treatment that
// cannot lose or obscure it — and it only LEAVES Clean when the aspect is
// extreme enough that Clean would waste the canvas. The three auto compositions:
//   • clean    — the adaptive floated card; the card itself takes the photo's
//                aspect, so the crop is ≈ zero for ANY moderate shape. The floor
//                AND the default for square / mild-wide images.
//   • split    — an extreme-aspect image shown WHOLE in a full-height column
//                (landscape) or full-width band (portrait): zero crop, and it
//                fills the canvas a skinny/squat Clean card would leave empty.
//   • full-bleed— full-bleed cover where the photo's aspect already MATCHES the
//                canvas (pano on landscape, tall on portrait), with the text in a
//                SOLID card so legibility is guaranteed (not a scrim gamble).
// `gallery` (contain on a matte — for diagrams/screenshots with whitespace we
// can't detect from aspect) and `statement` (text on a SCRIM over an unknown
// photo — a legibility gamble) are OPT-IN only; never auto-resolved. Each
// composition is itself orientation-aware in CSS; the table only says WHICH.
const RESOLVE_LANDSCAPE = Object.freeze({ pano: 'full-bleed', wide: 'clean', square: 'clean', tall: 'split', column: 'split' });
const RESOLVE_PORTRAIT  = Object.freeze({ pano: 'split', wide: 'split', square: 'clean', tall: 'full-bleed', column: 'full-bleed' });

// The full vocabulary. `clean`/`split`/`full-bleed` auto-resolve (tables above);
// `gallery`/`statement` are author-only opt-ins.
const COMPOSITIONS = Object.freeze(['clean', 'split', 'statement', 'gallery', 'full-bleed']);

/**
 * Resolve the composition for an image from its bucket and the deck orientation.
 * @param {string|null} bucket       from bucketForAspect (null → Clean floor)
 * @param {string} [orientation]     'portrait' selects the portrait table; any
 *                                   other value (landscape / square / undefined)
 *                                   uses the landscape table.
 * @returns {string} composition name (one of COMPOSITIONS)
 */
function resolveComposition(bucket, orientation) {
  if (!bucket) return 'clean';
  const table = orientation === 'portrait' ? RESOLVE_PORTRAIT : RESOLVE_LANDSCAPE;
  return table[bucket] || 'clean';
}

/**
 * An explicit author composition wins over the auto-resolver. Reads a section's
 * class list for a composition name.
 * @param {string} classStr  the section's class attribute
 * @returns {string|null}    composition name, or null if none is named (→ auto)
 */
function compositionFromClass(classStr) {
  if (typeof classStr !== 'string' || !classStr) return null;
  const classes = classStr.split(/\s+/);
  for (const c of classes) if (COMPOSITIONS.includes(c)) return c;
  return null;
}

// ── Stamping ahead of paint, from sizes a host already knows ─────────────────
// The browser half (lib/transformers/image-adaptive.js) measures a photo AFTER the section is in
// the DOM, so a live preview that swaps slides in place painted each image slide first with no
// composition at all — the panel filled the whole slide — then with the Clean floor, then with the
// final layout: two visible jumps per navigation, reported from an iPhone on #2412. A host that
// already knows a photo's bucket (it measured it earlier, under the frame's own content policy)
// stamps the section string BEFORE writing it, so the first painted frame is the final one.

const SECTION_OPEN = /<section\b[^>]*>/gi;
// The URL runs to its closing quote (`'`, or `&#39;` / `&quot;` inside the attribute) or `)`, NOT to
// the first `&`: a sized CDN address carries `&amp;` in its query (`?w=1600&amp;q=80`), and cutting
// it there made every such photo miss the cache and re-lay out on each visit (checker, #2412).
//
// The URL itself is read by a plain character class, then cut at the first `&#39;` / `&quot;` with
// `indexOf`: the same answer as the old `((?:(?!&#39;|&quot;)[^'")])+)`, whose lookahead group
// repeated once per character. WebKit's regex engine (JSC) gives up on that shape past about half a
// megabyte and returns no match, so on an iPhone every phone photo's slide was stamped final with no
// size and never measured (engineering/decisions/2026-11-03-pictures-at-drawn-size.md).
const BG_URL_RUN = /<div\b[^>]*\sclass\s*=\s*"[^"]*\bfeybon-bg\b[^"]*"[^>]*\sstyle\s*=\s*"[^"]*?url\(\s*(?:'|&#39;|&quot;)?([^'")]+)/i;
const BG_URL = {
  exec(text) {
    const m = BG_URL_RUN.exec(text);
    if (!m) return null;
    let raw = m[1];
    // Case-blind, as the old pattern's `/i` was: `&QUOT;` ends the address too.
    const lower = raw.toLowerCase();
    for (const stop of ['&#39;', '&quot;']) {
      const at = lower.indexOf(stop);
      if (at >= 0 && at < raw.length) raw = raw.slice(0, at);
    }
    return raw ? [m[0], raw] : null;
  },
};
// ONE pass over the three entities, so `&amp;#39;` decodes to the literal `&#39;` it spells rather
// than on to `'` — sequential replaces would unescape twice (CodeQL js/double-escaping).
const ENTITY = { amp: '&', '#39': "'", quot: '"' };
const decodeAttr = (v) => v.replace(/&(amp|#39|quot);/g, (_m, e) => ENTITY[e]).trim();

function attrValue(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return m ? m[1] : null;
}

/**
 * Stamp `data-img-bucket` + `data-img-composition` onto each adaptive `image` section whose panel
 * URL has a known bucket (`bucketOf(url)` returns a bucket name, or `undefined` when unknown).
 * A section whose size is NOT known yet gets the Clean floor plus `data-img-provisional`, so it
 * never paints composition-less (the full-slide flash); the browser pass still measures it,
 * because it treats a provisional stamp as unmeasured. A section already carrying a composition
 * (the build path stamped it from the file) is left alone, and an author's composition class
 * still wins over the bucket.
 * @param {string} html
 * @param {(url: string) => (string|null|undefined)} bucketOf
 * @param {string} [orientation] the deck box's orientation (`orientationFor`), as the runtime stamps it
 * @returns {string}
 */
function stampImageSections(html, bucketOf, orientation) {
  const src = String(html ?? '');
  return src.replace(SECTION_OPEN, (tag, at) => {
    const cls = attrValue(tag, 'class') || '';
    if (!/(?:^|\s)image(?:\s|$)/.test(cls) || /\sdata-img-composition\s*=/i.test(tag)) return tag;
    const end = src.indexOf('</section>', at);
    const u = BG_URL.exec(src.slice(at, end < 0 ? undefined : end));
    const forced = compositionFromClass(cls);
    const bucket = u ? bucketOf(decodeAttr(u[1])) : null;
    if (bucket && BUCKET_NAMES.includes(bucket)) {
      const comp = forced || resolveComposition(bucket, orientation);
      return tag.replace(/^<section\b/i, `<section data-img-bucket="${bucket}" data-img-composition="${comp}"`);
    }
    // Unknown (or no panel): the floor the browser pass would stamp anyway, marked provisional
    // when there is a panel left to measure. A photo that failed before (`null`) is measured
    // again too: the network may be back, and a stale failure must not hide a photo that loads.
    // Pending too: the slide's text stays hidden until the size is known, so it appears once, in
    // its final place, instead of moving when the photo lands (image.styles.css, image-adaptive.js).
    const mark = u ? ' data-img-provisional="" data-img-pending=""' : '';
    return tag.replace(/^<section\b/i, `<section data-img-composition="${forced || 'clean'}"${mark}`);
  });
}

module.exports = {
  BUCKETS, BUCKET_NAMES, bucketForAspect, aspectFromSvgTag,
  COMPOSITIONS, resolveComposition, compositionFromClass,
  stampImageSections,
};

