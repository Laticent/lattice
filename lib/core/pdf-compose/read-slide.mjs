/**
 * lib/core/pdf-compose/read-slide.mjs — the READER of the shared PDF writer.
 *
 * Runs INSIDE a page: the CLI's Chrome and the Studio's own browser run this same
 * file. It reads one laid-out slide into a DRAWING LIST — what the PDF will draw as
 * real text and real vector shapes — and marks everything else to stay in the
 * slide's photo. It never draws, and it never guesses: a thing it cannot place
 * exactly (rotated text, a text shadow, a gradient-filled glyph) is left to the photo,
 * where it still looks right. See engineering/decisions/2026-09-27-studio-export-one-engine.md §4 C.
 *
 * Coordinates are CSS px relative to the slide's top-left corner. SVG items carry
 * their own 2-D matrix (user space -> slide px) so a rotated axis label or a scaled
 * chart is placed exactly.
 */

// Every CSS value this file reads is a COMPUTED value the browser serialized (`url("…")`, escapes and all). The `url(…)`
// in it is read by the CSS tokenizer (lib/core/css-tokens.js, Segno P5), so an escaped quote or a `)` inside the
// address no longer ends it early.
import { cssCommaParts, cssUrls } from '../css-tokens.js';

/** The `url(…)` that opens `v` (after whitespace), or null. */
const leadingUrl = (v) => {
	const u = cssUrls(String(v ?? ''))[0];
	return u && !String(v).slice(0, u.from).trim() ? u : null;
};
const startsWithUrl = (v) => leadingUrl(v) !== null;

import { linkHrefKind } from '../content-policy.js';
import { screenMatrix } from '../svg-screen-matrix.mjs';
import { finishLayerPrims } from './finish-layer.mjs';

/**
 * Computed style through the element's OWN window: the Studio runs this module in its
 * parent page against a capture frame's document, where the global would be the wrong realm.
 */
const gcs = (el, pseudo) => el.ownerDocument.defaultView.getComputedStyle(el, pseudo);

/** Attribute marking an element whose own text the PDF draws (so the photo hides it). */
export const DRAWN_TEXT = 'data-pc-text';
/** Attribute marking an SVG element the PDF draws (so the photo drops it). */
export const DRAWN_SHAPE = 'data-pc-shape';
/** Attribute marking an element whose `::before` disc and `::after` mark the PDF draws (a checklist row's check). */
export const DRAWN_CHECK = 'data-pc-check';
/** Attribute naming which of an element's pseudo-elements (`before`, `after`) the PDF draws (a masked mark, an avatar's ring). */
export const DRAWN_MARK = 'data-pc-mark';
/** Attribute marking a list item whose words the PDF draws and whose marker stays in the photo (its value keys the item's `::marker` color rule). */
export const DRAWN_MARKER = 'data-pc-marker';

const SVG_SHAPES = 'path, line, rect, circle, ellipse, polyline, polygon';
const SVG_NOT_RENDERED = 'defs, clipPath, mask, pattern, symbol, marker, linearGradient, radialGradient';

/**
 * Any CSS color (rgb, color(srgb …), oklab, color-mix …) to sRGB bytes + alpha.
 * The browser paints it into one pixel and we read it back, so no color syntax is
 * parsed here — the engine owns color, not this file.
 */
function makeColorReader(doc) {
	const cvs = doc.createElement('canvas');
	cvs.width = cvs.height = 1;
	const cx = cvs.getContext('2d', { willReadFrequently: true });
	const cache = new Map();
	return (c) => {
		if (!c || c === 'none' || c === 'transparent' || startsWithUrl(c)) return null;
		if (cache.has(c)) return cache.get(c);
		cx.clearRect(0, 0, 1, 1);
		// Not a dead store: a canvas IGNORES a color string it cannot parse and keeps the last
		// fillStyle, so without this reset one unparseable value inherits the previous color.
		cx.fillStyle = '#000';
		cx.fillStyle = c;
		cx.fillRect(0, 0, 1, 1);
		const d = cx.getImageData(0, 0, 1, 1).data;
		const out = d[3] ? [d[0], d[1], d[2], d[3] / 255] : null;
		cache.set(c, out);
		return out;
	};
}

const parseMatrix = (t) => {
	if (!t || t === 'none') return [1, 0, 0, 1, 0, 0];
	const m = t.match(/matrix\(([^)]+)\)/);
	if (m) return m[1].split(',').map(Number);
	return null; // matrix3d and anything else: not a plain 2-D transform
};

/**
 * Walk from `el` up to the slide: the product of opacities, the uniform scale the
 * text is drawn at, and whether a rotation / skew / 3-D transform stands in the way
 * (then the text stays in the photo: an axis-aligned rect cannot place it).
 */
function ancestry(el, section) {
	let opacity = 1, scale = 1, plain = true;
	for (let e = el; e && e !== section.parentElement; e = e.parentElement) {
		const cs = gcs(e);
		opacity *= Number(cs.opacity);
		// An SVG element's transform is already in its screen CTM, which SVG items use.
		if (e.namespaceURI === 'http://www.w3.org/2000/svg') continue;
		const m = parseMatrix(cs.transform);
		if (!m || Math.abs(m[1]) > 1e-6 || Math.abs(m[2]) > 1e-6 || Math.abs(m[0] - m[3]) > 1e-6) plain = false;
		else scale *= m[0];
		const z = Number(cs.zoom);
		if (z && z !== 1) scale *= z;
	}
	return { opacity, scale, plain };
}

/** Fraction of `q` left visible by clipping ancestors (overflow, clip, clip-path). */
function visibleFraction(el, q, section) {
	let l = q.left, t = q.top, r = q.right, b = q.bottom;
	for (let e = el; e && e !== section; e = e.parentElement) {
		const cs = gcs(e);
		if (cs.clipPath !== 'none' || cs.clip !== 'auto' || cs.overflow !== 'visible') {
			const z = e.getBoundingClientRect();
			let zl = z.left, zt = z.top, zr = z.right, zb = z.bottom;
			// `clip: rect(top, right, bottom, left)` — the visually-hidden idiom (KaTeX's
			// screen-reader MathML is clipped to 1px) — is relative to the element's box.
			const m = cs.clip.match(/rect\(([^)]+)\)/);
			if (m) {
				const [ct, cr, cb, cl] = m[1].split(/[\s,]+/).map((v) => (v === 'auto' ? null : parseFloat(v)));
				zl = z.left + (cl ?? 0); zt = z.top + (ct ?? 0); zr = cr == null ? zr : z.left + cr; zb = cb == null ? zb : z.top + cb;
			}
			l = Math.max(l, zl); t = Math.max(t, zt); r = Math.min(r, zr); b = Math.min(b, zb);
		}
	}
	if (r <= l || b <= t) return 0;
	return ((r - l) * (b - t)) / Math.max(1e-6, q.width * q.height);
}

function transformCase(t, tt) {
	if (tt === 'uppercase') return t.toUpperCase();
	if (tt === 'lowercase') return t.toLowerCase();
	if (tt === 'capitalize') return t.replace(/^(\P{L}*)(\p{L})/u, (_, a, b) => a + b.toUpperCase());
	return t;
}

const family = (cs) => cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();

/**
 * A face's `size-adjust` (an @font-face descriptor) scales the glyphs the browser draws without
 * changing the computed font-size, and the PDF has no such descriptor: a run drawn at the computed
 * size would come out at the face's unadjusted size while each word sits where the browser measured
 * the adjusted glyphs (Inter at 87% collided words). So the run's size takes the factor of the loaded
 * FontFace nearest in weight and style — the type sets carry theirs (lib/fonts/text-faces.js
 * `sizeAdjust`), and an author's own @font-face with one is honored the same way. Family names match
 * case-insensitively, as the browser matches them. The same lookup as docs/src/lib/calco/reader.ts.
 */
const faceCaches = new WeakMap();
const pctOf = (v) => (typeof v === 'string' && v.endsWith('%') ? Number.parseFloat(v) / 100 : NaN);
function faceDescriptors(doc, fam, weight, italic) {
	let cache = faceCaches.get(doc);
	if (!cache) faceCaches.set(doc, (cache = new Map()));
	const want = fam.toLowerCase();
	const key = `${want}|${weight}|${italic}`;
	if (cache.has(key)) return cache.get(key);
	let best = null;
	doc.fonts?.forEach((f) => {
		if (f.status !== 'loaded' || f.family.replace(/^["']|["']$/g, '').toLowerCase() !== want) return;
		const w = Number.parseFloat(String(f.weight)) || 400;
		const d = Math.abs(w - weight) + ((f.style === 'italic') !== italic ? 1000 : 0);
		if (best && d >= best.d) return;
		const k = pctOf(String(f.sizeAdjust || '100%'));
		const asc = pctOf(String(f.ascentOverride || 'normal'));
		const desc = pctOf(String(f.descentOverride || 'normal'));
		best = { d, k: Number.isFinite(k) && k > 0 ? k : 1, box: Number.isFinite(asc) && Number.isFinite(desc) ? [asc, desc] : null };
	});
	const out = best ? { k: best.k, box: best.box, found: true } : { k: 1, box: null, found: false };
	cache.set(key, out);
	return out;
}
/**
 * The descriptors of the face the browser drew with: the first family in the stack that has a loaded FontFace, as
 * Calco's `usedFamily` picks it. `font-family: 'Missing', Inter` draws Inter at its 87%, so the first name is not enough.
 * A stack with no loaded web face (a system font) draws at its own metrics.
 */
const descriptorsOf = (cs, doc) => {
	const weight = Number(cs.fontWeight);
	const italic = cs.fontStyle !== 'normal';
	for (const name of cs.fontFamily.split(',')) {
		const fam = name.replace(/["']/g, '').trim();
		if (!fam) continue;
		const d = faceDescriptors(doc, fam, weight, italic);
		if (d.found) return d;
	}
	return { k: 1, box: null };
};
/** The size a run draws at: the computed font-size times its face's `size-adjust`. */
const drawnSize = (cs, doc) => parseFloat(cs.fontSize) * descriptorsOf(cs, doc).k;
/**
 * The line metrics the browser laid the run out with, `[ascent, descent]` in em, when its face overrides the file's
 * (`ascent-override` / `descent-override`: Newsreader in `typography: editorial`). The writer places an SVG run's baseline
 * from its glyph box with these; the font file's own metrics would put it 0.12 em high. Undefined for every other face.
 */
const lineMetricsOf = (cs, doc) => descriptorsOf(cs, doc).box || undefined;
const features = (cs) => {
	const f = {};
	if (/tabular-nums/.test(cs.fontVariantNumeric)) f.tnum = true;
	if (/lining-nums/.test(cs.fontVariantNumeric)) f.lnum = true;
	if (/oldstyle-nums/.test(cs.fontVariantNumeric)) f.onum = true;
	for (const m of (cs.fontFeatureSettings || '').matchAll(/"(\w{4})"\s*(on|off|\d+)?/g)) f[m[1]] = m[2] !== 'off' && m[2] !== '0';
	return f;
};

/**
 * Why a text element cannot be drawn as plain text — a reason string, or '' when it can.
 * Everything named here stays in the photo, untouched.
 */
function textRefusal(cs, el) {
	if (cs.textShadow !== 'none') return 'text-shadow';
	// A truncated line's "…" is painted with the text's fill: hidden with it, and never drawn.
	if (el && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth) return 'ellipsis';
	if (/text/.test(cs.backgroundClip) || /text/.test(cs.webkitBackgroundClip || '')) return 'background-clip:text';
	if (parseFloat(cs.webkitTextStrokeWidth) > 0) return 'text-stroke';
	if (cs.fontVariantCaps && cs.fontVariantCaps !== 'normal') return 'font-variant-caps';
	if (cs.writingMode && !cs.writingMode.startsWith('horizontal')) return 'writing-mode';
	if (cs.mixBlendMode !== 'normal') return 'blend-mode';
	return '';
}

const ROLE = { H1: 'H1', H2: 'H2', H3: 'H3', H4: 'H4', H5: 'H5', H6: 'H6', P: 'P', LI: 'LI', TH: 'TH', TD: 'TD',
	BLOCKQUOTE: 'BlockQuote', FIGCAPTION: 'Caption', CAPTION: 'Caption', PRE: 'Code', CODE: 'Code' };

/**
 * The block a run of text belongs to — its nearest ancestor that is not inline — and that
 * block's structure role. The PDF's tag tree groups words by it, so a screen reader reads
 * a heading as a heading and a paragraph as one paragraph, as Chrome's tagged PDF does.
 */
function blockOf(el, section) {
	let e = el;
	while (e && e !== section && /^(inline|contents)/.test(gcs(e).display) && e.parentElement) e = e.parentElement;
	return { block: e, role: ROLE[e.tagName] || 'P' };
}

/**
 * Where Chrome puts the baseline inside a text run's box, for one font at one size —
 * MEASURED, not derived: Blink rounds ascent and descent its own way, and deriving them from
 * the font's tables put a 48px title 2px high (measured 2026-09-27). A probe span in the
 * same font, holding a zero-size baseline-aligned marker, gives the offset from the run's
 * top to its baseline; cached per font and size.
 */
function makeBaselineProbe(doc, host) {
	const cache = new Map();
	return (cs, scale) => {
		const key = `${cs.fontFamily}|${cs.fontSize}|${cs.fontWeight}|${cs.fontStyle}|${cs.fontStretch}|${cs.fontVariationSettings}`;
		if (cache.has(key)) return cache.get(key) * scale;
		const span = doc.createElement('span');
		span.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:nowrap;line-height:normal;visibility:hidden';
		for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariationSettings', 'fontKerning', 'fontFeatureSettings']) span.style[p] = cs[p];
		span.textContent = 'Hx';
		const mark = doc.createElement('i');
		mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
		span.appendChild(mark);
		host.appendChild(span);
		const r = doc.createRange();
		r.selectNodeContents(span.firstChild);
		const off = mark.getBoundingClientRect().top - r.getBoundingClientRect().top;
		span.remove();
		cache.set(key, off);
		return off * scale;
	};
}

/**
 * Split a Range's text into per-line pieces when it wraps (a hyphenated or long word).
 *
 * Each character is placed by ITS OWN box, not the range's bounding box. At a break inside a word the
 * range over the next line's first letter starts on the boundary, and Chrome reports a box at the end of
 * the line above as well as the letter's own: the bounding box then put that letter on the wrong line (a
 * portrait cover's "straightforward" read as "straightforw" / "   ard.", the owner's Yearn deck,
 * 2026-11-05). Measured in Chrome 131: at a HYPHENATED break the last letter of the line reports two
 * boxes on its line, its own and then the dash the browser drew after it, and the next line's first
 * letter reports that dash box and then its own; at a forced (`overflow-wrap`) break neither reports a
 * second box. So a letter whose boxes sit on two lines takes the later one, and a letter with a second
 * box on its own line ends its piece with the dash (`hyphen`, its right edge in `hyphenRight`), which the
 * writer draws, since the dash is the browser's and not in the text.
 */
function linePieces(node, start, end) {
	const out = [];
	const r = node.ownerDocument.createRange();
	let cur = null;
	for (let i = start; i < end; i++) {
		r.setStart(node, i); r.setEnd(node, i + 1);
		const rs = [...r.getClientRects()].filter((x) => x.width || x.height);
		if (!rs.length) continue;
		const split = rs.length > 1 && Math.abs(rs[rs.length - 1].top - rs[0].top) >= 1;
		const q = split ? rs[rs.length - 1] : rs[0];
		const dash = !split && rs.length > 1 && rs[1].left >= rs[0].right - 0.5 ? rs[1] : null;
		if (cur && Math.abs(q.top - cur.top) < 1) {
			cur.end = i + 1; cur.right = Math.max(cur.right, q.right);
		} else {
			cur = { start: i, end: i + 1, top: q.top, left: q.left, right: q.right, bottom: q.bottom, height: q.height };
			out.push(cur);
		}
		if (dash) { cur.hyphen = true; cur.hyphenRight = dash.right; }
	}
	return out;
}

/**
 * Read one slide.
 * @param {Element} section the laid-out slide (`section[data-feybon-slide]`)
 * @returns {{ w:number, h:number, words:object[], shapes:object[], links:object[], stats:object }}
 *   Every word and shape keeps a live `el` reference for the orchestrator; it is
 *   dropped before anything crosses a process boundary.
 */
/** A grapheme cluster a text font may not draw: a pictograph, a flag, a keycap. */
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;
let graphemes = null;

/** A word split into runs, each emoji cluster a run of its own: `[{ start, end, emoji }]` in text-node offsets. */
function emojiRuns(word, at) {
	if (!EMOJI.test(word)) return [{ start: at, end: at + word.length, emoji: false }];
	graphemes = graphemes || new Intl.Segmenter(undefined, { granularity: 'grapheme' });
	const runs = [];
	for (const g of graphemes.segment(word)) {
		const emoji = EMOJI.test(g.segment);
		const last = runs[runs.length - 1];
		if (!emoji && last && !last.emoji) last.end = at + g.index + g.segment.length;
		else runs.push({ start: at + g.index, end: at + g.index + g.segment.length, emoji });
	}
	return runs;
}

/** Device px per em an emoji's picture is drawn at: 4x a 40px heading, sharp to 400% on body text. */
const EMOJI_PX = 160;
/** Room around the glyph's advance box: a color glyph can paint a little past it. */
const EMOJI_PAD = 0.15;
const emojiCache = new WeakMap();
const unquote = (f) => f.trim().replace(/^['"]|['"]$/g, '').toLowerCase();

/**
 * One emoji as the picture its glyph paints, in the element's own font stack (so the deck's emoji font,
 * or the machine's under `font-embedding: system-emoji`): `{ key, png, wEm, hEm, ascEm, pad }`, with the box in ems
 * from the browser's measure (`q`, the run's rect, and `base`, its baseline, both in screen px). Cached per
 * document by cluster and font, so a deck draws each emoji once. Null when the page cannot paint it.
 */
function emojiArt(doc, cluster, cs, size, q, base) {
	if (!(size > 0) || !(q.width > 0)) return null;
	// The families the page asks a picture to leave out (`data-feybon-omit-fonts`, the Studio's `font-embedding: system-emoji`), as the
	// camera leaves them out (`withoutFontFaces`): the canvas draws with the page's loaded faces, so naming one would paint it anyway.
	const omit = new Set((doc.documentElement.getAttribute('data-feybon-omit-fonts') || '').split(',').map(unquote).filter(Boolean));
	const stack = cs.fontFamily.split(',').map((f) => f.trim()).filter((f) => f && !omit.has(unquote(f)));
	const font = `${cs.fontStyle} ${cs.fontWeight} ${EMOJI_PX}px ${stack.join(', ') || 'sans-serif'}`;
	// The ink is part of the picture: a text-presentation symbol (✔︎, ♥) paints in the element's color.
	const key = `${cluster}\u0000${font}\u0000${cs.color}`;
	let cache = emojiCache.get(doc);
	if (!cache) { cache = new Map(); emojiCache.set(doc, cache); }
	if (cache.has(key)) return cache.get(key);
	const wEm = q.width / size, hEm = q.height / size, ascEm = (base - q.top) / size;
	let art = null;
	try {
		const cvs = doc.createElement('canvas');
		cvs.width = Math.ceil((wEm + 2 * EMOJI_PAD) * EMOJI_PX);
		cvs.height = Math.ceil((hEm + 2 * EMOJI_PAD) * EMOJI_PX);
		const cx = cvs.getContext('2d');
		cx.font = font;
		cx.textBaseline = 'alphabetic';
		cx.fillStyle = cs.color;
		cx.fillText(cluster, EMOJI_PAD * EMOJI_PX, (EMOJI_PAD + ascEm) * EMOJI_PX);
		const px = cx.getImageData(0, 0, cvs.width, cvs.height).data;
		let ink = false;
		for (let i = 3; i < px.length && !ink; i += 4) ink = px[i] > 0;
		if (ink) art = { key: cache.size + 1, cluster, png: cvs.toDataURL('image/png'), wEm, hEm, ascEm, pad: EMOJI_PAD };
	} catch {}
	// A failure is not cached: an export that ran before the emoji font loaded would keep it for the document's life.
	if (art) cache.set(key, art);
	return art;
}

export function readSlide(section) {
	// Every paint-over check hit-tests with elementsFromPoint, which skips `pointer-events:
	// none` — exactly how scrims and overlays are written. For the read, an element that
	// PAINTS A BOX hit-tests whatever its pointer-events. Only those: an empty full-slide SVG
	// (sketch mode's rough-ink layer) would otherwise 'cover' every word under it and push
	// them out of the text layer (the third checker pass, 2026-09-27).
	const undo = [];
	for (const el of [section, ...section.querySelectorAll('*')]) {
		if (el.closest('svg')) continue;
		const cs = gcs(el);
		if (cs.pointerEvents !== 'none' || !paintsBox(cs)) continue;
		undo.push([el, el.style.getPropertyValue('pointer-events'), el.style.getPropertyPriority('pointer-events')]);
		el.style.setProperty('pointer-events', 'auto', 'important');
	}
	const unglyph = materializeIconGlyphs(section);
	try {
		return readSlideInner(section);
	} finally {
		unglyph();
		for (const [el, v, pr] of undo) { if (v) el.style.setProperty('pointer-events', v, pr); else el.style.removeProperty('pointer-events'); }
	}
}

const GLYPH_MARK = 'data-pc-glyph';
/**
 * An icon drawn as a Feybon Icons glyph is the `::before` of a span, `content: attr(data-glyph)`, so the character is
 * never document text (lib/plugins/icons/icons.inline.js `glyphHtml`). For the read it becomes the span's text, in the
 * same place, and the `::before` is switched off, so the word reader takes it like any other word; the returned function
 * puts the page back. After that the span's color hides the drawn `::before` from the photo as it hides any word.
 */
function materializeIconGlyphs(section) {
	const doc = section.ownerDocument;
	const spans = [...section.querySelectorAll(':is(.fey-icon-glyph, .fey-pill-glyph) > [data-glyph]')].filter((el) => {
		const ps = gcs(el, '::before');
		return el.getClientRects().length && ps.display !== 'none' && ps.content && ps.content !== 'none' && ps.content !== 'normal' && !el.firstChild;
	});
	if (!spans.length) return () => {};
	const rule = doc.createElement('style');
	rule.textContent = `[${GLYPH_MARK}]::before{content:none!important}`;
	doc.head.appendChild(rule);
	for (const el of spans) {
		el.setAttribute(GLYPH_MARK, '');
		el.textContent = el.getAttribute('data-glyph') || '';
	}
	return () => {
		for (const el of spans) {
			el.textContent = '';
			el.removeAttribute(GLYPH_MARK);
		}
		rule.remove();
	};
}

function readSlideInner(section) {
	const doc = section.ownerDocument;
	// Bring the slide to the viewport's top-left: `elementsFromPoint` (the paint-over check
	// for images) sees only what is on screen, and the CLI stacks its slides vertically.
	const win = doc.defaultView;
	const r0 = section.getBoundingClientRect();
	if (r0.top || r0.left) win.scrollTo(win.scrollX + r0.left, win.scrollY + r0.top);
	const box = section.getBoundingClientRect();
	const ox = box.left, oy = box.top;
	const color = makeColorReader(doc);
	const baselineOf = makeBaselineProbe(doc, doc.body); // off the slide: nothing observing it reacts
	const words = [], shapes = [], links = [];
	const stats = { clippedWords: 0, refusedText: {}, refusedShapes: {}, refusedImages: {} };
	const sids = new Map();
	const sidOf = (block) => { if (!sids.has(block)) sids.set(block, sids.size); return sids.get(block); };
	const refuse = (bag, why) => { stats[bag][why] = (stats[bag][why] || 0) + 1; };

	// ── HTML text: one run per word, placed at the box the browser measured ──────────
	const walker = doc.createTreeWalker(section, 4 /* NodeFilter.SHOW_TEXT */);
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const el = n.parentElement;
		if (!el || !n.textContent.trim()) continue;
		// HTML inside an SVG <foreignObject> (Mermaid's node labels) is laid out in the SVG's
		// user space: the SVG's own scale applies on top of the CSS one.
		let svgScale = 1, svgPlain = true;
		if (el.closest('svg')) {
			const fo = el.closest('foreignObject');
			if (!fo) continue; // SVG <text> is read below, under its own matrix
			// Not `screenMatrix`: `ancestry` below already counts the scale of the HTML around the <svg>, which Safari leaves out here.
			const M = fo.getScreenCTM();
			if (!M || Math.abs(M.b) > 1e-6 || Math.abs(M.c) > 1e-6 || Math.abs(M.a - M.d) > 1e-6) svgPlain = false;
			else svgScale = M.a;
		}
		const cs = gcs(el);
		if (cs.visibility !== 'visible' || cs.display === 'none') continue;
		// text-overflow sits on the BLOCK that clips (the text may be in an inline child of it).
		let why = textRefusal(cs, el);
		for (let e = el.parentElement; !why && e && e !== section; e = e.parentElement) if (gcs(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth) why = 'ellipsis';
		const anc = ancestry(el, section);
		if (why || !anc.plain || !svgPlain) { refuse('refusedText', why || 'transform'); continue; }
		anc.scale *= svgScale;
		const fill = color(cs.webkitTextFillColor || cs.color);
		if (!fill) continue; // transparent text: nothing to draw, nothing to hide
		const blk = blockOf(el, section);
		const base = {
			el, sid: sidOf(blk.block), role: blk.role, fam: family(cs), wt: Number(cs.fontWeight), it: cs.fontStyle !== 'normal',
			size: drawnSize(cs, el.ownerDocument) * anc.scale, lineMetrics: lineMetricsOf(cs, el.ownerDocument),
			ls: (cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing)) * anc.scale,
			feat: features(cs), color: fill, op: anc.opacity,
		};
		// An icon drawn as a Feybon Icons glyph copies as what a screen reader says (engineering/decisions/2026-11-01-icon-font.md
		// § 3.4): an inline icon its label, an icon inside a labeled pill nothing (it is decorative there). A private-use
		// codepoint means nothing outside our font.
		const glyphBox = el.closest('.fey-icon-glyph, .fey-pill-glyph');
		if (glyphBox) {
			const host = glyphBox.closest('.fey-icon, .fey-pill');
			base.actual = host?.getAttribute('role') === 'img' ? host.getAttribute('aria-label') || '' : '';
		}
		const re = /\S+/g;
		const txt = n.textContent;
		for (let m = re.exec(txt); m; m = re.exec(txt)) {
			// An emoji is its own run: the deck's text font rarely draws it, and the writer then draws it from a
			// picture of the glyph (emojiArt) while the letters beside it stay real text. Without the split, one
			// emoji sent its whole element (a paragraph) to the photo, unselectable.
			const runs = emojiRuns(m[0], m.index);
			// `capitalize` touches the word's first LETTER, which may sit in a run after a leading emoji ("🚀launch").
			const firstLetterRun = runs.findIndex((run) => /\p{L}/u.test(txt.slice(run.start, run.end)));
			runs.forEach((run, r) => {
				const pieces = linePieces(n, run.start, run.end);
				pieces.forEach((p, i) => {
					const q = { left: p.left, top: p.top, right: p.right, bottom: p.bottom, width: p.right - p.left, height: p.bottom - p.top };
					if (visibleFraction(el, q, section) < 0.5) { stats.clippedWords++; return; }
					// `joinNext`: a word the browser broke across lines continues in the next piece, and a run
					// continues in the next run, so the text layer must not put a space inside it.
					// `capitalize` touches a word's FIRST letter only, not the start of each line piece.
					const cased = transformCase(txt.slice(p.start, p.end), (r === Math.max(0, firstLetterRun) && i === 0) || cs.textTransform !== 'capitalize' ? cs.textTransform : 'none');
					// The dash the browser drew at a hyphenated break (linePieces) is drawn too, as an ASCII hyphen: every
					// font has it, and a reader's copy joins the pieces back into the word with it.
					const t = p.hyphen && i < pieces.length - 1 ? `${cased}-` : cased;
					const w = p.hyphen && i < pieces.length - 1 ? p.hyphenRight - p.left : q.width;
					const baseY = q.top - oy + baselineOf(cs, anc.scale);
					const word = { ...base, t, x: q.left - ox, top: q.top - oy, w, h: q.height, base: baseY, joinNext: i < pieces.length - 1 || r < runs.length - 1 };
					if (run.emoji) word.art = emojiArt(doc, t, cs, base.size, q, baseY + oy);
					words.push(word);
				});
			});
		}
	}

	// A spark's end dot is drawn as a vector over its line (below), so the line is not read as covered by it.
	const dots = [];
	for (const el of section.querySelectorAll('.fey-spark-dot')) {
		const d = dotOf(el, section, color, ox, oy, doc);
		if (d.why) refuse('refusedShapes', `dot-${d.why}`);
		if (d.shape) dots.push(d.shape);
	}
	const overlays = makeOverlayModel(section, doc, new Set(dots.map((sh) => sh.el)));
	// An avatar's tile is drawn UNDER its face (the SVG below), and its ring over it.
	const rings = [];
	for (const el of section.querySelectorAll('.fey-avatar')) {
		const t = tileOf(el, section, color, overlays, doc, ox, oy);
		if (t.why) refuse('refusedShapes', `tile-${t.why}`);
		if (t.fill) shapes.push(t.fill);
		if (t.ring) rings.push(t.ring);
	}
	// Text something paints OVER (a redaction bar, a scrim, a stacked card) stays in the
	// photo, under it: drawn on top it would show — and copy — what the slide hides.
	const covered = new Set();
	for (const w of words) {
		if (covered.has(w.el)) continue;
		if (textCovered(w.el, ox + w.x + w.w / 2, oy + w.top + w.h / 2, doc) || overlays.pseudoOver(w.el, inkBand(ox + w.x, oy + w.top, w.w, w.h))) covered.add(w.el);
	}
	if (covered.size) {
		for (let i = words.length - 1; i >= 0; i--) if (covered.has(words[i].el)) { words.splice(i, 1); refuse('refusedText', 'covered'); }
	}

	// ── SVG: shapes and text, each under its own matrix ────────────────────────────────
	// Outermost <svg> only: a nested one's shapes are already its ancestor's descendants, and
	// reading them again drew each twice (a 50% fill came out opaque).
	for (const svg of section.querySelectorAll('svg')) {
		if (svg.parentElement?.closest('svg')) continue;
		// An <svg> the page does not draw (its own or an ancestor's `display:none`: an icon's <svg> while its glyph shows)
		// has no box. Its shapes still compute as displayed, and their matrix is the identity, so each was drawn at the
		// page's top-left corner.
		if (!svg.getClientRects().length) continue;
		// The SVG must find its own box in a hit test, or a `pointer-events: none` SVG reads as covered by whatever
		// paints under it. Forced once for the whole SVG: toggling the inline style per shape would invalidate its
		// subtree every call (about 4.8 ms a shape).
		const release = forceHittable(svg, doc);
		try {
			// One check for the whole SVG first: nothing painted over it means no shape needs one
			// (a 3,000-shape chart costs 16 hit tests, not 48,000).
			const svgClear = !overlays.covers(svg.getBoundingClientRect(), svg);
			for (const el of svg.querySelectorAll(`${SVG_SHAPES}, text`)) {
				if (el.closest(SVG_NOT_RENDERED)) continue;
				const cs = gcs(el);
				if (cs.display === 'none' || cs.visibility !== 'visible') continue;
				// Clip paths are drawn (as PDF clipping paths); masks and filters are not.
				let masked = '';
				let undrawn = false;
				for (let e = el; e && e !== svg.parentElement; e = e.parentElement) {
					const c = gcs(e);
					// A shape under a `display:none` group is not drawn, though its own display says otherwise.
					if (c.display === 'none') { undrawn = true; break; }
					if (c.mask && c.mask !== 'none') masked = 'mask';
					else if (c.filter !== 'none') masked = 'filter';
				}
				if (undrawn) continue;
				let clips = masked ? null : readClips(el, svg, ox, oy);
				if (clips === false) masked = 'clip-path';
				// The browser also clips to every <svg> viewport on the way up (inline SVG is
				// `overflow: hidden` by default) and to every overflow-clipping HTML ancestor.
				// KaTeX draws a square root's bar 400em wide and relies on both to crop it: without
				// them the bar ran to the edge of the page (the checker's pass, 2026-09-27).
				if (clips) clips = [...clips, ...svgViewportClips(el, svg, ox, oy), ...htmlClips(svg, section, ox, oy)];
				const M = screenMatrix(el);
				if (!M) continue;
				// Drawn over the photo, a shape would bury anything the photo paints ABOVE it: a card
				// laid over a diagram, a scrim over a chart. Then it stays in the photo, where the
				// browser already stacked it (the thin-line sweep, 2026-09-27).
				if (!masked && !svgClear && overlays.covers(el.getBoundingClientRect(), svg)) masked = 'covered';
				const mat = [M.a, M.b, M.c, M.d, M.e - ox, M.f - oy];
				const op = ancestry(el, section).opacity;
				if (el.tagName.toLowerCase() === 'text') {
					if (masked) { refuse('refusedText', `svg-${masked}`); continue; }
					const n = el.getNumberOfChars();
					if (!n || !el.textContent.trim()) continue;
					// One run per stretch of characters on a common baseline (tspans can restart x/y).
					const text = el.textContent;
					// Each character is painted by the element that holds its text node: Mermaid sets a
					// sequence participant's name on the <tspan> (`text.actor > tspan`) while the
					// <text> carries the box's fill, so the <text>'s own fill drew the name in the box's
					// color — invisible on every PDF the writer made (#2577 follow-up).
					const owners = [];
					for (const w = doc.createTreeWalker(el, 4); w.nextNode();) {
						for (let k = w.currentNode.data.length; k--;) owners.push(w.currentNode.parentElement);
					}
					const inkOf = new Map();
					const inkFor = (owner) => {
						if (!inkOf.has(owner)) { const o = gcs(owner); inkOf.set(owner, { c: color(o.fill), op: Number(o.fillOpacity) }); }
						return inkOf.get(owner);
					};
					// A character with no solid ink (`fill: none`, a gradient or pattern) is not ours to draw. When
					// ALL of them have none the element is not drawn at all, as before (it stays in the photo,
					// where the browser paints it). When only SOME do, drawing the rest would hide the whole
					// element from the photo and lose those characters (a gradient-filled word beside a solid
					// one), so the element stays in the photo whole.
					const inked = [];
					for (let i = 0; i < n; i++) if (!/\s/.test(text[i] ?? ' ')) inked.push(!!inkFor(owners[i] || el).c);
					if (!inked.some(Boolean)) continue;
					if (!inked.every(Boolean)) { refuse('refusedText', 'svg-mixed-fill'); continue; }
					// `text-transform` is applied to the WHOLE text and read back per character, so `capitalize`
					// sees where a word starts even when a colored span splits the word. A transform that changes
					// the length (`ß` to `SS`) is applied per run instead, as it always was.
					const tt = cs.textTransform;
					const cased = tt && tt !== 'none' ? transformCase(text, tt) : text;
					const keep = cased.length === text.length;
					let run = null;
					let runInk = null;
					const flush = () => { if (run?.t.trim()) words.push({ ...run, t: keep ? run.t : transformCase(run.t, tt) }); run = null; };
					for (let i = 0; i < n; i++) {
						const p = el.getStartPositionOfChar(i), ex = el.getExtentOfChar(i);
						const ch = keep ? cased[i] : text[i];
						const ink = inkFor(owners[i] || el);
						if (!ink.c) { flush(); continue; }
						// Same run only when the ink is the same: the color AND the opacity.
						if (run && runInk.c === ink.c && runInk.op === ink.op && Math.abs(p.y - run.py) < 0.01 && Math.abs(ex.x - run.end) < Math.max(1, ex.width * 0.6)) {
							run.t += ch; run.end = ex.x + ex.width; run.w = run.end - run.px; continue;
						}
						flush();
						runInk = ink;
						run = { el, sid: sidOf(svg), role: 'Figure', svg: true, mat, clips, t: ch, px: ex.x, py: p.y, etop: ex.y, eh: ex.height, end: ex.x + ex.width, w: ex.width,
							fam: family(cs), wt: Number(cs.fontWeight), it: cs.fontStyle !== 'normal', size: drawnSize(cs, el.ownerDocument), lineMetrics: lineMetricsOf(cs, el.ownerDocument),
							ls: 0, feat: features(cs), color: ink.c, op: op * ink.op };
					}
					flush();
					continue;
				}
				// Arrowheads (marker-start/mid/end) are drawn by the browser from the path; the writer
				// does not draw markers, so a marked path stays in the photo whole, markers and all.
				if (!masked && [cs.markerStart, cs.markerMid, cs.markerEnd].some((m) => m && m !== 'none')) masked = 'marker';
				if (masked) { refuse('refusedShapes', masked); continue; }
				const d = shapePath(el);
				if (!d) continue;
				// `non-scaling-stroke` holds the width in SCREEN px; the writer strokes in user space.
				const sw = (parseFloat(cs.strokeWidth) || 0) / (cs.vectorEffect === 'non-scaling-stroke' ? Math.sqrt(Math.abs(mat[0] * mat[3] - mat[1] * mat[2])) || 1 : 1);
				const fillPaint = readPaint(el, cs.fill, color);
				const strokePaint = sw ? readPaint(el, cs.stroke, color) : null;
				if (fillPaint?.refuse || strokePaint?.refuse || strokePaint?.grad) { refuse('refusedShapes', fillPaint?.refuse || strokePaint?.refuse || 'gradient-stroke'); continue; }
				const fill = fillPaint?.solid || null, stroke = strokePaint?.solid || null;
				const grad = fillPaint?.grad || null;
				if (!fill && !grad && !stroke) continue;
				shapes.push({ el, d, mat, clips, fill, grad, fop: op * Number(cs.fillOpacity), stroke, sop: op * Number(cs.strokeOpacity), sw,
					cap: cs.strokeLinecap, join: cs.strokeLinejoin, dash: cs.strokeDasharray, rule: cs.fillRule });
			}
		} finally {
			release();
		}
	}

	shapes.push(...rings, ...dots);

	// ── Raster images: <img> and single-layer CSS backgrounds, at their own resolution ──
	const images = [];
	const sidOfImg = (el) => sidOf(el);
	for (const el of section.querySelectorAll('*')) {
		if (el.closest('svg')) continue;
		const cs = gcs(el);
		if (cs.display === 'none' || cs.visibility !== 'visible') continue;
		const isImg = el.tagName === 'IMG';
		const bgUrl = !isImg && startsWithUrl(cs.backgroundImage) ? cs.backgroundImage : '';
		if (!isImg && !bgUrl) continue;
		const why = placementRefusal(el, cs, isImg, section);
		if (why) { refuse('refusedImages', why); stats.needsSharpPhoto = true; continue; }
		const place = isImg ? imgPlacement(el, cs) : bgPlacement(el, cs);
		if (!place) { refuse('refusedImages', isImg ? 'img-geometry' : 'bg-geometry'); stats.needsSharpPhoto = true; continue; }
		// Drawn over the photo, the image would cover anything the photo paints ABOVE it (a
		// scrim over a background, a badge over a picture). Then it stays in the photo, and
		// the photo is taken sharper instead.
		if (paintedAbove(el, isImg, place, doc)) { refuse('refusedImages', 'covered'); stats.needsSharpPhoto = true; continue; }
		const anc = ancestry(el, section);
		images.push({
			el, kind: isImg ? 'img' : 'bg', url: place.url,
			x: place.x - ox, y: place.y - oy, w: place.w, h: place.h,
			clips: [roundedClip(el, cs, ox, oy), ...htmlClips(el, section, ox, oy)].filter(Boolean),
			op: anc.opacity, sid: isImg ? sidOfImg(el) : -1, alt: isImg ? el.getAttribute('alt') || '' : '',
			// `from-image` (the default) means the browser turned a picture stored turned; `none` means it drew the stored
			// pixels. The writer draws the same way (compose.mjs, write-pdf.mjs `turnMatrix`).
			orient: cs.imageOrientation || 'from-image',
			// A fill the element paints behind the picture: `hideDrawn` keeps an <img>'s.
			ground: color(cs.backgroundColor),
			// The size the browser laid the picture out at: for a quarter turn, its sides show whether this browser turned it.
			natural: isImg ? [el.naturalWidth, el.naturalHeight] : null,
		});
	}

	// ── HTML borders: the hard, thin lines a stretched photo blurs ─────────────────────
	// A card's border or a heading's rule is one of the few HARD edges left in the photo, and
	// the one a big screen shows: at 4K a 1x photo smears a 1px border across 5px. Solid
	// borders are drawn as vectors instead — straight sides as rectangles, an even rounded
	// border as a ring — and hidden in the photo (hideDrawn: border-color transparent). Fills
	// stay in the photo on purpose: a fill drawn on top would bury whatever the photo still
	// carries inside the box. Anything not drawable exactly stays in the photo, as before.
	//
	// ONE EXCEPTION to "fills stay in the photo": an inline CHIP (a pill, an inline code span) —
	// a box placed by the text flow, whose whole content is text the PDF draws. Its position comes from the
	// text flow before it, and a camera that re-lays the slide out does not reproduce that flow:
	// the Studio's camera (html-to-image) re-sets every font size to floor(px) - 0.1, so a
	// 14.976px caption is photographed at 13.9px, ends ~13px early, and the pill after it moved
	// left over the caption's last letters (kpi, examples/studio-present.md p.4). The chip's
	// box is drawn from the LIVE geometry instead, fill and border, and hidden in the photo, so
	// no camera's text metrics can move it. Nothing of the photo is buried: its only content is
	// text, which is drawn on top. (Exact font sizes are not the fix: the clone then WRAPS the
	// caption, because a content-sized box is serialized a hair narrower than its content.)
	const drawnWords = new Map();
	for (const w of words) drawnWords.set(w.el, (drawnWords.get(w.el) || 0) + 1);
	for (const el of section.querySelectorAll('*')) {
		if (el.closest('svg')) continue;
		const cs = gcs(el);
		if (cs.display === 'none' || cs.visibility !== 'visible') continue;
		const sides = ['Top', 'Right', 'Bottom', 'Left'].map((k) => ({ k, w: parseFloat(cs[`border${k}Width`]) || 0, style: cs[`border${k}Style`], c: color(cs[`border${k}Color`]) }))
			.map((s) => ({ ...s, on: s.w > 0 && s.style !== 'none' && s.style !== 'hidden' && !!s.c }));
		const chip = chipOf(el, cs, sides, section, color, drawnWords, overlays, doc);
		if (chip.why) refuse('refusedShapes', `chip-${chip.why}`);
		if (chip.fill) {
			const r = el.getBoundingClientRect();
			const anc = ancestry(el, section);
			const x = r.left - ox, y = r.top - oy;
			const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => px(cs[`border${k}Radius`]) * anc.scale);
			const k = Math.min(1, r.width / Math.max(1e-6, radii[0] + radii[1]), r.width / Math.max(1e-6, radii[3] + radii[2]), r.height / Math.max(1e-6, radii[0] + radii[3]), r.height / Math.max(1e-6, radii[1] + radii[2]));
			const outer = radii.map((v) => v * k);
			// `background-clip: padding-box` stops the fill at the border's inner edge.
			const [t, rt, b, l] = chip.inset ? sides.map((q) => (q.on ? q.w * anc.scale : 0)) : [0, 0, 0, 0];
			const inner = outer.map((v, i) => Math.max(0, v - [Math.max(t, l), Math.max(t, rt), Math.max(b, rt), Math.max(b, l)][i]));
			shapes.push({ el, chip: true, d: roundedRectPath(x + l, y + t, r.width - l - rt, r.height - t - b, chip.inset ? inner : outer), mat: [1, 0, 0, 1, 0, 0], clips: htmlClips(el, section, ox, oy), fill: chip.fill, grad: null, fop: anc.opacity,
				stroke: null, sop: 0, sw: 0, rule: 'nonzero' });
		}
		if (!sides.some((s) => s.on)) continue;
		const why = borderRefusal(el, cs, sides, section);
		if (why) { refuse('refusedShapes', `border-${why}`); continue; }
		const anc = ancestry(el, section);
		// Inside a see-through group the browser blends the border over the BACKGROUND; drawn
		// over the photo it would blend over the element's own fill, which the photo keeps.
		if (anc.opacity < 0.999) { refuse('refusedShapes', 'border-opacity'); continue; }
		// An inline box that wraps has a border piece per line, not one box around them all.
		if (el.getClientRects().length > 1) { refuse('refusedShapes', 'border-wrapped'); continue; }
		const r = el.getBoundingClientRect();
		if (!r.width || !r.height) continue;
		// A chip's coverage was measured on its own geometry (chipOf), which is what lets its border
		// leave the photo with its fill: the two must never be split between photo and vector.
		if (!chip.fill && borderCovered(el, r, sides, anc.scale, doc)) { refuse('refusedShapes', 'border-covered'); continue; }
		const x = r.left - ox, y = r.top - oy, w = r.width, h = r.height;
		const [t, rt, b, l] = sides.map((s) => (s.on ? s.w * anc.scale : 0));
		const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => px(cs[`border${k}Radius`]) * anc.scale);
		let d;
		if (radii.some(Boolean)) {
			// borderRefusal guarantees four equal sides here: a ring, outer box minus inner box.
			if (w <= 2 * t || h <= 2 * t) { refuse('refusedShapes', 'border-radius'); continue; }
			// CSS scales every radius down together when adjacent ones overflow the box, and the
			// inner curve is that CLAMPED radius minus the border width.
			const k = Math.min(1, w / Math.max(1e-6, radii[0] + radii[1]), w / Math.max(1e-6, radii[3] + radii[2]), h / Math.max(1e-6, radii[0] + radii[3]), h / Math.max(1e-6, radii[1] + radii[2]));
			const outer = radii.map((v) => v * k);
			d = roundedRectPath(x, y, w, h, outer) + roundedRectPath(x + t, y + t, w - 2 * t, h - 2 * t, outer.map((v) => Math.max(0, v - t)));
		} else {
			// Non-overlapping rectangles, so a translucent border does not double at the corners.
			const rect = (rx, ry, rw, rh) => (rw > 0 && rh > 0 ? `M${rx} ${ry}H${rx + rw}V${ry + rh}H${rx}Z` : '');
			d = rect(x, y, w, t) + rect(x, y + h - b, w, b) + rect(x, y + t, l, h - t - b) + rect(x + w - rt, y + t, rt, h - t - b);
		}
		const c = sides.find((s) => s.on).c;
		shapes.push({ el, border: true, d, mat: [1, 0, 0, 1, 0, 0], clips: htmlClips(el, section, ox, oy), fill: c, grad: null, fop: anc.opacity,
			stroke: null, sop: 0, sw: 0, rule: radii.some(Boolean) ? 'evenodd' : 'nonzero' });
	}

	// ── Checks: the disc, its rings and its mark, as vectors ──────────────────────────
	// A check (`.fey-state`, a matrix or state-cells `.state`, a checklist row's `li.state`) is a
	// circle painted by box-shadow rings with a mark masked over it. Left in the photo it is a
	// 13-pixel picture at 1x, soft at any zoom and in print (followups.d 2978-p1). Each part is
	// drawn instead, in the order the browser paints it, and the check leaves the photo.
	for (const host of section.querySelectorAll('.fey-state, .state, .label-set-key-mark')) {
		if (host.closest('svg')) continue;
		const got = checkOf(host, section, color, drawnWords, overlays, doc, ox, oy);
		if (got.why) refuse('refusedShapes', `check-${got.why}`);
		if (got.shapes) shapes.push(...got.shapes);
	}
	// Every other masked pseudo-element mark (a check's own mark was drawn with its disc above).
	const checkHosts = new Set(shapes.filter((sh) => sh.check).map((sh) => sh.el));
	for (const host of section.querySelectorAll('*')) {
		if (host.closest('svg') || checkHosts.has(host) || host.matches('.fey-state, .state, .label-set-key-mark')) continue;
		for (const which of ['::before', '::after']) {
			const m = maskedMarkOf(host, which, section, color, doc, ox, oy);
			if (m.why) refuse('refusedShapes', `mark-${m.why}`);
			if (m.shape) shapes.push(m.shape);
		}
	}

	// ── The slide's own EDGE: the spectrum bar and the dark slide's hairline ───────────
	// The section paints its top edge itself, as a gradient: a light slide's bar is a
	// `border-image` on its top border, a dark slide's hairline a 1px `background-image`
	// (base.elements.css, base.modifiers.css, the `spectrum-<edge>` rails). Left in the photo,
	// a 4K slide's rule is downsampled with it (the photo stops at 2560 px) and comes out soft:
	// a dark keyline 86 levels off Chrome's print. Each is drawn as an axial shading instead,
	// exact at any size, and dropped from the photo (hideDrawn).
	// The finish layer first: drawn as vectors, it no longer covers the section's own edge, which the writer then draws over it.
	let finishLayer = readFinishLayer(section, color, ox, oy, refuse);
	for (const edge of readSectionEdges(section, color, ox, oy, refuse, doc, finishLayer)) shapes.push(edge);
	finishLayer = withSectionLayers(finishLayer, shapes, refuse);
	// The overlay strips of a full-bleed frame (`.slide-bar`, lib/core/slide-bar.js) are the top layer of the slide:
	// drawn last, so a vector rule or border the writer draws over the photo cannot cross the bar.
	for (const bar of readBarOverlays(section, color, ox, oy, refuse, doc)) shapes.push(bar);

	// ── Links: page.pdf() keeps them clickable, so the writer must too ─────────────────
	const allSlides = [...doc.querySelectorAll('section[data-feybon-slide]')];
	for (const a of section.querySelectorAll('a[href]')) {
		// The one question every surface asks (content-policy.js): another slide, https, mailto or tel. Anything else
		// draws as the text it is and gets no link, the same as the preview, where the sanitizer drops its address.
		const raw = a.getAttribute('href') || '';
		const kind = linkHrefKind(raw);
		let link = null;
		if (kind === 'slide') {
			// A jump inside the deck: to the slide that holds the target.
			let target = null;
			try { target = doc.getElementById(decodeURIComponent(raw.slice(1))); } catch {}
			const page = target ? allSlides.indexOf(target.closest('section[data-feybon-slide]') || target) : -1;
			if (page >= 0) link = { dest: page };
		} else if (kind) link = { href: a.href };
		if (!link) continue;
		for (const q of a.getClientRects()) if (q.width && q.height) links.push({ ...link, x: q.left - ox, y: q.top - oy, w: q.width, h: q.height });
	}

	return { w: box.width, h: box.height, words, shapes, images, links, stats, finishLayer };
}

/**
 * The slide's finish layer (`section.finish > .finish-layer`, lib/base/base.finish.css § COMPOSITOR) as
 * vector drawing, or null when it stays in the photo. Left in the photo it is a 1x picture, usually a
 * JPEG, which blocks and blotches a faint glow (engineering/decisions/2026-11-20-backdrop-gradient-fidelity.md).
 *
 * The finish layer is the bottom plane of the slide (`--z-canvas`): only the section's own fill, its
 * background edge and an inset shadow paint under it. So the writer draws the section's color, the
 * finish layer, and then the photo taken with BOTH hidden (a transparent picture of what is left), and the
 * stacking matches the browser's. Anything that would break that order keeps the finish layer in the photo,
 * under a `finish-layer-*` reason: something painted under the plane, an effect on the finish layer, a layer
 * finish-layer.mjs does not read, or a see-through slide.
 *
 * FACE. A finish has a rich screen face (glows that fade to transparent) and a flatter export face
 * written for Chrome's print, whose rasterizers drew alpha fades through gray (base.finish.css § THE
 * OPAQUE FLIP). The writer draws the fade itself, so it reads the SCREEN face, unless the finish layer's mark
 * or edge paints: those stay in the photo on the export face, and an export mark ends on solid canvas
 * that would show as a patch over a rich glow.
 */
function readFinishLayer(section, color, ox, oy, refuse) {
	const bd = [...section.children].find((c) => c.classList.contains('finish-layer'));
	if (!bd) return null;
	const cs = gcs(bd);
	if (!/gradient\(/.test(cs.backgroundImage)) return null;
	const no = (why) => { refuse('refusedShapes', why); return null; };
	const scs = gcs(section);
	const edgeWhy = edgeRefusal(section, scs);
	if (edgeWhy) return no(edgeWhy.replace(/^edge-/, 'finish-layer-'));
	if (cs.filter !== 'none' || cs.backdropFilter !== 'none' || cs.mixBlendMode !== 'normal' || cs.transform !== 'none' || cs.clipPath !== 'none'
		|| (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none')
		|| (cs.backgroundBlendMode && !/^normal(, normal)*$/.test(cs.backgroundBlendMode))) return no('finish-layer-effect');
	if (!/^scroll(, scroll)*$/.test(cs.backgroundAttachment) || /text/.test(cs.backgroundClip)) return no('finish-layer-geometry');
	// With no border, the border box and the padding box are the element's own box, where its layers are placed and painted.
	// The finish layer carries the slide's padding, which moves nothing unless a layer is placed or clipped to the content box.
	if (['Top', 'Right', 'Bottom', 'Left'].some((k) => px(cs[`border${k}Width`]) > 0) || /content-box/.test(`${cs.backgroundOrigin} ${cs.backgroundClip}`)) return no('finish-layer-geometry');
	if (color(cs.backgroundColor)) return no('finish-layer-fill');
	const bg = color(scs.backgroundColor);
	if (!bg || bg[3] < 0.999 || Number(scs.opacity) < 0.999) return no('finish-layer-see-through');
	const rect = bd.getBoundingClientRect();
	const lw = px(cs.width) + px(cs.paddingLeft) + px(cs.paddingRight), lh = px(cs.height) + px(cs.paddingTop) + px(cs.paddingBottom);
	if (!(lw > 0 && lh > 0 && rect.width > 0)) return null;
	// An inset shadow paints over the section's background and so under the finish layer. A sharp one (no blur: a `frame` finish's
	// keyline and mat, a tone rail) is a ring of solid color, drawn as one even-odd path: the padding box minus the box moved
	// by its offset and shrunk by its spread. One with a blur stays, with the finish layer, in the photo.
	const rings = [];
	{
		const sr = section.getBoundingClientRect();
		const sc = rect.width / lw;
		const bwS = ['Top', 'Right', 'Bottom', 'Left'].map((k) => (scs[`border${k}Style`] === 'none' || scs[`border${k}Style`] === 'hidden' ? 0 : px(scs[`border${k}Width`])));
		// The section's padding box in the finish layer's own units.
		const pb = [(sr.left - rect.left) / sc + bwS[3], (sr.top - rect.top) / sc + bwS[0], sr.width / sc - bwS[1] - bwS[3], sr.height / sc - bwS[0] - bwS[2]];
		// CSS paints the first shadow on top: drawn last.
		for (const sh of (scs.boxShadow === 'none' ? [] : splitTop(scs.boxShadow)).reverse()) {
			if (!/\binset\b/.test(sh)) continue;
			const ink = color(shadowInk(sh));
			if (!ink) continue;
			const [dx = 0, dy = 0, blur = 0, spread = 0] = shadowNums(sh);
			if (blur > 0) return no('finish-layer-under-shadow');
			const inner = [pb[0] + dx + spread, pb[1] + dy + spread, pb[2] - 2 * spread, pb[3] - 2 * spread];
			const path = [['M', pb[0], pb[1]], ['L', pb[0] + pb[2], pb[1]], ['L', pb[0] + pb[2], pb[1] + pb[3]], ['L', pb[0], pb[1] + pb[3]], ['Z']];
			if (inner[2] > 0 && inner[3] > 0) path.push(['M', inner[0], inner[1]], ['L', inner[0] + inner[2], inner[1]], ['L', inner[0] + inner[2], inner[1] + inner[3]], ['L', inner[0], inner[1] + inner[3]], ['Z']);
			rings.push({ kind: 'fill', ring: true, path, rule: 'evenodd', clip: pb, c: ink.slice(0, 3), a: ink[3] });
		}
	}
	// Nothing in the section may paint under the finish layer's plane (a lower z-index, or the same one earlier in the tree).
	// The canvas plane is negative (`--z-canvas: -2`): at 0 or above, the slide's static content paints under the finish layer in
	// the browser, while the photo would put it over the drawing.
	const z = Number.parseInt(cs.zIndex, 10);
	if (!Number.isFinite(z) || z >= 0) return no('finish-layer-plane');
	let before = true;
	for (const el of section.querySelectorAll('*')) {
		if (el === bd) { before = false; continue; }
		if (bd.contains(el)) continue;
		const ecs = gcs(el);
		// A z-index applies to a positioned box, and also to a flex or grid item (a slide is a flex box): one at -3 paints under
		// the finish layer in the browser.
		if (ecs.position === 'static' && !/(flex|grid)$/.test(gcs(el.parentElement).display)) continue;
		const ez = Number.parseInt(ecs.zIndex, 10);
		if (Number.isFinite(ez) && (ez < z || (ez === z && before)) && el.getClientRects().length) return no('finish-layer-under');
	}
	for (const p of ['::before', '::after']) {
		const ps = gcs(section, p);
		const pz = Number.parseInt(ps.zIndex, 10);
		if (ps.content !== 'none' && ps.content !== 'normal' && ps.position !== 'static' && Number.isFinite(pz) && (pz < z || (pz === z && p === '::before'))) return no('finish-layer-under');
	}
	// The mark (`::before`) and the edge (`::after`) fill the finish layer's box above its own layers, and the mask layer (a child)
	// sits above both (base.finish.css § COMPOSITOR). A pseudo-element painted only by gradients over that whole box is drawn too;
	// one that holds text (a ghost numeral) or anything else stays in the photo, and so does every pseudo above it, so the order
	// holds. What stays must not be dimmed with the rest by a group opacity: drawn apart, the glow would show through it.
	// Ink, strictly: a transparent shadow or a `none, none` image list paints nothing (paintsBox counts both).
	const boxInk = (c) => c.display !== 'none' && c.visibility === 'visible' && Number(c.opacity) > 0 && (!!color(c.backgroundColor)
		|| c.backgroundImage.split(',').some((v) => v.trim() !== 'none')
		|| (c.boxShadow !== 'none' && splitTop(c.boxShadow).some((sh) => color(shadowInk(sh))))
		|| ['Top', 'Right', 'Bottom', 'Left'].some((k) => px(c[`border${k}Width`]) > 0 && c[`border${k}Style`] !== 'none' && !!color(c[`border${k}Color`]))
		|| (px(c.outlineWidth) > 0 && c.outlineStyle !== 'none' && !!color(c.outlineColor)));
	const ink = (ps) => ps.content !== 'none' && ps.content !== 'normal' && (boxInk(ps) || (ps.content.length > 2 && ps.display !== 'none' && ps.visibility === 'visible' && !!color(ps.color)));
	const pseudoDrawable = (ps) => ps.content === '""' && ps.position === 'absolute' && ps.transform === 'none' && ps.filter === 'none' && ps.mixBlendMode === 'normal'
		&& Number(ps.opacity) >= 0.999 && !color(ps.backgroundColor) && ps.boxShadow === 'none' && ps.clipPath === 'none'
		&& (!ps.maskImage || ps.maskImage === 'none') && (!ps.webkitMaskImage || ps.webkitMaskImage === 'none')
		&& (!ps.backgroundBlendMode || /^normal(, normal)*$/.test(ps.backgroundBlendMode)) && /^scroll(, scroll)*$/.test(ps.backgroundAttachment)
		&& ['Top', 'Right', 'Bottom', 'Left'].every((k) => px(ps[`border${k}Width`]) === 0 && px(ps[`padding${k}`]) === 0)
		&& Math.abs(px(ps.left)) < 0.5 && Math.abs(px(ps.top)) < 0.5 && Math.abs(px(ps.width) - lw) < 0.5 && Math.abs(px(ps.height) - lh) < 0.5
		&& Number.parseInt(ps.zIndex, 10) < kidZ();
	const kidZ = () => Math.min(Infinity, ...[...bd.children].filter((k) => k.getClientRects().length).map((k) => { const kz = Number.parseInt(gcs(k).zIndex, 10); return Number.isFinite(kz) ? kz : 0; }));
	const pick = (c) => ({ image: c.backgroundImage, size: c.backgroundSize, position: c.backgroundPosition, repeat: c.backgroundRepeat });
	const pseudos = ['::before', '::after'];
	// What is drawn, bottom first, as `{ el, image, pseudos }` (hideDrawn takes each out of the photo); everything after it in paint
	// order stays in the photo, which the writer lays over the drawing, so the order holds.
	const hide = [{ el: bd, image: true, pseudos: [] }];
	let done = true;
	for (const p of pseudos) {
		const ps = gcs(bd, p);
		if (!ink(ps)) continue;
		if (!pseudoDrawable(ps)) { done = false; break; }
		hide[0].pseudos.push(p);
	}
	// The MASK layer above the finish (`.finish-layer-mask`: a spotlight's scrim, a strength veil, the clear panel), read on the
	// export face: on screen the clear panel is a blur, which a PDF cannot draw; the export face draws the same falloff with
	// two ramps (base.finish.css § THE STUDIO RASTER), and `maskedFill` (finish-layer.mjs) draws those.
	const maskStack = [];
	const kids = [...bd.children].filter((k) => k.getClientRects().length);
	if (done && kids.length) {
		const k = kids[0];
		const kc = gcs(k);
		const kr = k.getBoundingClientRect();
		const sc = rect.width / lw;
		const at = (x, y, w, h) => [(x - rect.left) / sc, (y - rect.top) / sc, w / sc, h / sc];
		const plain = kids.length === 1 && kc.position === 'absolute' && kc.transform === 'none' && kc.filter === 'none' && kc.mixBlendMode === 'normal' && Number(kc.opacity) >= 0.999
			&& kc.clipPath === 'none' && (!kc.maskImage || kc.maskImage === 'none') && (!kc.webkitMaskImage || kc.webkitMaskImage === 'none') && !k.children.length && !k.textContent.trim()
			&& ['Top', 'Right', 'Bottom', 'Left'].every((q) => px(kc[`border${q}Width`]) === 0) && /^scroll(, scroll)*$/.test(kc.backgroundAttachment)
			&& !/content-box/.test(`${kc.backgroundOrigin} ${kc.backgroundClip}`) && !color(kc.backgroundColor) && !(kc.backgroundBlendMode && !/^normal(, normal)*$/.test(kc.backgroundBlendMode));
		if (!plain) done = false;
		else {
			const kbox = at(kr.left, kr.top, kr.width, kr.height);
			const entry = { el: k, image: false, pseudos: [] };
			if (kc.backgroundImage.split(',').some((v) => v.trim() !== 'none')) { maskStack.push({ ...pick(kc), box: kbox, clip: kbox }); entry.image = true; }
			hide.push(entry);
			for (const p of pseudos) {
				const ps = gcs(k, p);
				if (!ink(ps)) continue;
				// A pseudo placed inside the mask layer's padding box: its own box, padding and mask boxes, in finish layer units.
				// A sharp OUTER shadow (no blur, no offset: the `frame` finish's keyline, which the mask layer repeats) is a ring of
				// solid color around the box, drawn under the box's own background, first shadow on top.
				const shadows = ps.boxShadow === 'none' ? [] : splitTop(ps.boxShadow).map((sh) => {
					const ink = color(shadowInk(sh));
					const [dx = 0, dy = 0, blur = 0, spread = 0] = shadowNums(sh);
					return { ink, inset: /\binset\b/.test(sh), plain: !dx && !dy && !blur && spread >= 0, spread };
				}).filter((x) => x.ink);
				const ok = ps.content === '""' && ps.position === 'absolute' && ps.transform === 'none' && ps.filter === 'none' && ps.mixBlendMode === 'normal' && Number(ps.opacity) >= 0.999
					&& !color(ps.backgroundColor) && ps.clipPath === 'none' && shadows.every((x) => !x.inset && x.plain) && px(ps.borderTopLeftRadius) === 0
					&& ['Top', 'Right', 'Bottom', 'Left'].every((q) => px(ps[`border${q}Width`]) === 0) && /^scroll(, scroll)*$/.test(ps.backgroundAttachment)
					&& new Set(splitTop(ps.backgroundOrigin)).size === 1 && !/content-box/.test(ps.backgroundClip) && /^(border-box|no-clip)(, (border-box|no-clip))*$/.test(ps.maskClip || 'border-box')
					&& (!ps.maskMode || /^(match-source|alpha)(, (match-source|alpha))*$/.test(ps.maskMode));
				if (!ok) { done = false; break; }
				const pl = px(ps.paddingLeft), pt = px(ps.paddingTop), pw = px(ps.width), ph = px(ps.height);
				const bx = [kbox[0] + px(ps.left), kbox[1] + px(ps.top), pw + pl + px(ps.paddingRight), ph + pt + px(ps.paddingBottom)];
				// It paints only inside the finish layer: the clip is clamped there, so a huge box costs nothing (the red team's
				// 80000 px pseudo-element took 62 s to sample unclamped).
				const inBox = [Math.max(bx[0], kbox[0]), Math.max(bx[1], kbox[1])];
				const clipBx = [inBox[0], inBox[1], Math.min(bx[0] + bx[2], kbox[0] + kbox[2]) - inBox[0], Math.min(bx[1] + bx[3], kbox[1] + kbox[3]) - inBox[1]];
				if (!(clipBx[2] > 0 && clipBx[3] > 0)) { entry.pseudos.push(p); continue; }
				const cbox = [bx[0] + pl, bx[1] + pt, pw, ph];
				if (shadows.length) {
					const ringPrims = shadows.reverse().map((x) => {
						const o = [bx[0] - x.spread, bx[1] - x.spread, bx[2] + 2 * x.spread, bx[3] + 2 * x.spread];
						const path = [['M', o[0], o[1]], ['L', o[0] + o[2], o[1]], ['L', o[0] + o[2], o[1] + o[3]], ['L', o[0], o[1] + o[3]], ['Z'],
							['M', bx[0], bx[1]], ['L', bx[0] + bx[2], bx[1]], ['L', bx[0] + bx[2], bx[1] + bx[3]], ['L', bx[0], bx[1] + bx[3]], ['Z']];
						return { kind: 'fill', path, rule: 'evenodd', clip: kbox, c: x.ink.slice(0, 3), a: x.ink[3] };
					});
					maskStack.push({ prims: ringPrims });
				}
				const maskImg = ps.maskImage && ps.maskImage !== 'none' ? ps.maskImage : ps.webkitMaskImage && ps.webkitMaskImage !== 'none' ? ps.webkitMaskImage : null;
				const pbox = bx; // no border: the padding box is the border box
				const boxOf = (v) => (/content-box/.test(v) ? cbox : pbox);
				const oBox = boxOf(splitTop(ps.backgroundOrigin)[0]);
				const mBox = boxOf(splitTop(ps.maskOrigin || 'border-box')[0]);
				maskStack.push(maskImg
					? { ...pick(ps), box: oBox, clip: clipBx, mask: { image: maskImg, size: ps.maskSize, position: ps.maskPosition, repeat: ps.maskRepeat, composite: ps.maskComposite || 'add', box: mBox } }
					: { ...pick(ps), box: oBox, clip: clipBx });
				entry.pseudos.push(p);
			}
		}
	}
	const leftInk = !done;
	const opacity = Number(cs.opacity);
	// A group opacity (a strength without a mask, `--finish-opacity`, a Foundry finish's baked strength) dims the finish layer
	// as ONE group. Drawn piece by piece it is exact for the glow picture (blended onto a flat slide color) and within a level
	// for a texture or fade over it (t·a·α·(1−α) of the difference: 0.09 · 0.13 · 0.24 at strength 40). Three things break it:
	// a part of the finish layer left in the photo, which the drawing's opacity cannot reach; the section's own layers, which the
	// glow picture would carry and which the screen leaves at full strength (`withSectionLayers`); and the section's rings,
	// which the writer leaves at full strength (`ring`).
	if (opacity < 0.999 && leftInk) return no('finish-layer-group');
	// The finish's own layers on the screen face when none of them stays in the photo; else the export face throughout.
	const read = () => [pick(gcs(bd)), ...hide[0].pseudos.map((p) => pick(gcs(bd, p)))];
	let face = section.classList.contains('feybon-exporting') ? 'export' : 'screen';
	let stack = read();
	// Anything left in the photo (a ghost numeral, a mask layer the reader could not draw) is on the export face, so the
	// drawing takes that face too: two faces on one slide do not belong together.
	if (face === 'export' && !leftInk) {
		section.classList.remove('feybon-exporting');
		try { stack = read(); face = 'screen'; } finally { section.classList.add('feybon-exporting'); }
	}
	stack.push(...maskStack);
	if (rings.length) stack.unshift({ prims: rings });
	const got = finishLayerPrims({ stack, box: [0, 0, lw, lh], bg: bg.slice(0, 3) });
	if (got.refuse) return no(got.refuse);
	if (!got.prims.length) return null;
	const s = rect.width / lw;
	// The section's own layers paint under the finish layer. A drawn edge (the hairline) is taken by the edge reader; any other
	// layer joins the drawing at the bottom (`withSectionLayers`), or the finish layer stays in the photo.
	const secImages = splitTop(scs.backgroundImage);
	let section0 = null;
	if (secImages.some((v) => v !== 'none')) {
		const sr = section.getBoundingClientRect();
		const bw = ['Top', 'Right', 'Bottom', 'Left'].map((k) => (scs[`border${k}Style`] === 'none' || scs[`border${k}Style`] === 'hidden' ? 0 : px(scs[`border${k}Width`])));
		const at = (q) => [(q[0] - rect.left) / s, (q[1] - rect.top) / s, q[2] / s, q[3] / s];
		const border = [sr.left, sr.top, sr.width, sr.height];
		const padding = [sr.left + bw[3] * s, sr.top + bw[0] * s, sr.width - (bw[1] + bw[3]) * s, sr.height - (bw[0] + bw[2]) * s];
		const box = (v) => (/content-box/.test(v) ? null : at(/padding-box/.test(v) ? padding : border));
		const origin = splitTop(scs.backgroundOrigin), clip = splitTop(scs.backgroundClip);
		const okSec = scs.backgroundAttachment.split(',').every((v) => v.trim() === 'scroll') && new Set(origin).size === 1 && new Set(clip).size === 1 && box(origin[0]) && box(clip[0]);
		section0 = okSec ? { image: scs.backgroundImage, size: scs.backgroundSize, position: scs.backgroundPosition, repeat: scs.backgroundRepeat, box: box(origin[0]), clip: box(clip[0]), section: true } : { refuse: 'finish-layer-section-image' };
	}
	// The inline values hideDrawn replaces, so a retake (compose.mjs, `edge-ink`) can put the finish layer back exactly.
	const prev = [...hide.filter((h) => h.image).map((h) => [h.el, 'background-image']), [section, 'background-color'], ...(rings.length ? [[section, 'box-shadow']] : [])].map(([el, prop]) => [el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
	return { prims: got.prims, mat: [s, 0, 0, s, rect.left - ox, rect.top - oy], box: [0, 0, lw, lh], opacity, bg: bg.slice(0, 3), face, el: bd, hide, prev, stack, section0, sectionEl: section, rings: rings.length > 0 };
}

/** The lengths of one computed box-shadow entry, in order (x, y, blur, spread), in px. No regex: a scan of its words. */
function shadowNums(sh) {
	const ink = shadowInk(sh);
	return (ink ? sh.replace(ink, ' ') : sh).split(' ').filter((t) => t.endsWith('px')).map(parseFloat).filter(Number.isFinite);
}

/** The color of one computed box-shadow entry (`rgb(…)`, `rgba(…)` or `color(…)`), as text, or ''. No regex: a scan. */
function shadowInk(sh) {
	for (const head of ['rgba(', 'rgb(', 'color(']) {
		const i = sh.indexOf(head);
		if (i < 0) continue;
		const j = sh.indexOf(')', i);
		return j < 0 ? '' : sh.slice(i, j + 1);
	}
	return '';
}

/**
 * Once the edges are read: the section's own background layers that no edge took, drawn at the bottom of the finish layer, or
 * the finish layer back in the photo (null) when they cannot be. A drawn background edge leaves nothing else to draw.
 */
function withSectionLayers(finishLayer, shapes, refuse) {
	if (!finishLayer) return null;
	const sec = finishLayer.section0;
	delete finishLayer.section0;
	if (!sec || shapes.some((sh) => sh.edge === 'background' && sh.el === finishLayer.sectionEl)) return finishLayer;
	if (sec.refuse) { refuse('refusedShapes', sec.refuse); return null; }
	// Under a dimmed finish layer the section's layers stay at full strength; flattened into its glow picture they would dim.
	if (finishLayer.opacity < 0.999) { refuse('refusedShapes', 'finish-layer-group'); return null; }
	// The drawing is clipped to the finish layer's box. A finish layer inset from the slide (beside a tone rail) would lose the part of
	// the section's own layers outside it, so those stay in the photo with the finish layer.
	const [cx, cy, cw, ch] = sec.clip, [bx, by, bw, bh] = finishLayer.box;
	if (cx < bx - 0.5 || cy < by - 0.5 || cx + cw > bx + bw + 0.5 || cy + ch > by + bh + 0.5) { refuse('refusedShapes', 'finish-layer-section-image'); return null; }
	const got = finishLayerPrims({ stack: [sec, ...finishLayer.stack], box: finishLayer.box, bg: finishLayer.bg });
	if (got.refuse) { refuse('refusedShapes', got.refuse.replace(/^finish-layer-/, 'finish-layer-section-')); return null; }
	finishLayer.prims = got.prims;
	finishLayer.sectionImage = true;
	const el = finishLayer.sectionEl;
	finishLayer.prev.push([el, 'background-image', el.style.getPropertyValue('background-image'), el.style.getPropertyPriority('background-image')]);
	return finishLayer;
}

const matOf = (m) => [m.a, m.b, m.c, m.d, m.e, m.f];
const mul = (A, B) => [
	A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
	A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
	A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
];
const localTransform = (el) => {
	const t = el.transform?.baseVal?.consolidate();
	return t ? matOf(t.matrix) : [1, 0, 0, 1, 0, 0];
};
const refTarget = (el, v) => {
	const ref = cssUrls(v).find((u) => u.value.startsWith('#') && u.value.length > 1);
	return ref ? el.ownerDocument.getElementById(ref.value.slice(1)) : null;
};

/**
 * Every clip path that applies to `el` (its own and its ancestors' within the SVG), each
 * as path data plus the matrix from its space to slide px. `[]` when nothing clips it,
 * `false` when a clip is something this writer cannot reproduce (then the photo keeps it).
 */
/** The viewport of every <svg> from `el` up to `svg` that clips its overflow, as rectangles. */
function svgViewportClips(el, svg, ox, oy) {
	const out = [];
	for (let e = el.parentElement; e && e !== svg.parentElement; e = e.parentElement) {
		if (e.tagName.toLowerCase() !== 'svg') continue;
		const cs = gcs(e);
		if (cs.overflow === 'visible' || cs.overflow === 'auto') continue;
		const outer = !(e.parentElement instanceof e.ownerDocument.defaultView.SVGElement);
		if (outer) {
			// The outermost <svg> is a CSS box: its viewport is the CONTENT box.
			const r = e.getBoundingClientRect();
			const [t, rt, b, l] = ['Top', 'Right', 'Bottom', 'Left'].map((k) => px(cs[`border${k}Width`]) + px(cs[`padding${k}`]));
			out.push([{ d: `M${r.left + l - ox} ${r.top + t - oy}H${r.right - rt - ox}V${r.bottom - b - oy}H${r.left + l - ox}Z`, mat: [1, 0, 0, 1, 0, 0] }]);
		} else {
			// A nested <svg> clips to its x/y/width/height in its PARENT's user space; its
			// bounding box is the content's extent, not the viewport.
			const M = screenMatrix(e.parentElement);
			if (!M) continue;
			const v = (a) => e[a]?.baseVal?.value || 0;
			const w = e.width?.baseVal?.value, h = e.height?.baseVal?.value;
			if (!w || !h) continue;
			out.push([{ d: `M${v('x')} ${v('y')}h${w}v${h}h${-w}Z`, mat: [M.a, M.b, M.c, M.d, M.e - ox, M.f - oy] }]);
		}
	}
	return out;
}

function readClips(el, svg, ox, oy) {
	const out = [];
	for (let e = el; e && e !== svg.parentElement; e = e.parentElement) {
		const v = gcs(e).clipPath;
		if (!v || v === 'none') continue;
		const cp = refTarget(e, v);
		if (!cp || cp.tagName.toLowerCase() !== 'clippath') return false; // basic shapes, geometry boxes
		const M = screenMatrix(e);
		if (!M) return false;
		let base = mul([M.a, M.b, M.c, M.d, M.e - ox, M.f - oy], localTransform(cp));
		if (cp.clipPathUnits?.baseVal === 2) { // objectBoundingBox
			const b = e.getBBox();
			base = mul(base, [b.width, 0, 0, b.height, b.x, b.y]);
		}
		const parts = [];
		for (const c of cp.children) {
			const tag = c.tagName.toLowerCase();
			if (tag === 'use' || tag === 'text' || gcs(c).clipPath !== 'none') return false;
			const d = shapePath(c);
			if (d) parts.push({ d, mat: mul(base, localTransform(c)) });
		}
		if (!parts.length) return false;
		// One clipping path is one matrix: a union whose parts sit in different spaces would
		// need its points transformed here, and nothing in the engine emits one.
		if (parts.some((q) => q.mat.some((v, i) => Math.abs(v - parts[0].mat[i]) > 1e-6))) return false;
		out.push(parts); // the union of `parts`, intersected with every other entry
	}
	return out;
}

const lengthIn = (len, bbox) => {
	const v = len.baseVal;
	if (v.unitType === 2 /* PERCENTAGE */) return v.valueInSpecifiedUnits / 100;
	return bbox ? v.valueInSpecifiedUnits : v.value;
};

/**
 * An SVG paint (`fill` / `stroke` computed value): `{ solid }`, `{ grad }`, `null` for
 * none, or `{ refuse }` for a paint the writer cannot draw exactly (patterns, stops whose
 * alpha varies, `spreadMethod` other than pad).
 */
function readPaint(el, v, color) {
	if (!v || v === 'none') return null;
	const lead = leadingUrl(v);
	if (!lead) { const c = color(v); return c ? { solid: c } : null; }
	const g = refTarget(el, v);
	// An SVG paint's fallback color follows its `url(…)`: `url(#g) red`.
	if (!g) { const fb = v.slice(lead.to).trimStart(); const c = fb && color(fb); return c ? { solid: c } : null; }
	const kind = g.tagName.toLowerCase();
	if (kind !== 'lineargradient' && kind !== 'radialgradient') return { refuse: 'pattern' };
	// Stops may come from an `href`-ed gradient.
	let stopsFrom = g;
	for (let i = 0; i < 8 && !stopsFrom.querySelector('stop'); i++) {
		const href = stopsFrom.href?.baseVal;
		const next = href && el.ownerDocument.getElementById(href.replace(/^#/, ''));
		if (!next) break;
		stopsFrom = next;
	}
	const stops = [...stopsFrom.querySelectorAll('stop')].map((st) => {
		const cs = gcs(st);
		const c = color(cs.stopColor) || [0, 0, 0, 0];
		return { o: Math.min(1, Math.max(0, st.offset.baseVal)), c: [c[0], c[1], c[2]], a: c[3] * Number(cs.stopOpacity) };
	});
	if (!stops.length) return null;
	for (let i = 1; i < stops.length; i++) stops[i].o = Math.max(stops[i].o, stops[i - 1].o);
	if (stops.some((s) => Math.abs(s.a - stops[0].a) > 0.004)) return { refuse: 'gradient-alpha' };
	if (g.spreadMethod && g.spreadMethod.baseVal > 1) return { refuse: 'gradient-spread' };
	const bboxUnits = g.gradientUnits.baseVal === 2;
	let space = localTransform(g); // gradientTransform
	if (bboxUnits) { const b = el.getBBox(); space = mul([b.width, 0, 0, b.height, b.x, b.y], space); }
	const L = (name) => lengthIn(g[name], bboxUnits);
	const coords = kind === 'lineargradient'
		? [L('x1'), L('y1'), L('x2'), L('y2')]
		// An absent fx/fy means "at the centre"; the DOM reports its 50% default instead.
		: [g.hasAttribute('fx') ? L('fx') : L('cx'), g.hasAttribute('fy') ? L('fy') : L('cy'), 0, L('cx'), L('cy'), L('r')];
	return { grad: { type: kind === 'lineargradient' ? 'linear' : 'radial', coords, space, stops, alpha: stops[0].a } };
}

/** Why a raster placement stays in the photo — a reason, or '' when the writer draws it. */
function placementRefusal(el, cs, isImg, section) {
	if (!ancestry(el, section).plain) return 'transform';
	if (cs.filter !== 'none') return 'filter';
	if (cs.mixBlendMode !== 'normal') return 'blend-mode';
	if (cs.maskImage && cs.maskImage !== 'none') return 'mask';
	if (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') return 'mask';
	if (cs.clipPath !== 'none') return 'clip-path';
	if (isImg) return el.complete && el.naturalWidth ? '' : 'not-loaded';
	// One url() layer, not repeated: a gradient layer or a tile is the photo's job.
	if (cssCommaParts(cs.backgroundImage).length > 1) return 'bg-layers';
	// A repeat never shows under `cover` (the one tile already covers the area).
	if (!/^no-repeat/.test(cs.backgroundRepeat) && cs.backgroundSize.trim() !== 'cover') return 'bg-repeat';
	if (cs.backgroundAttachment === 'fixed') return 'bg-fixed';
	return '';
}

/**
 * The section's own gradient edges, as shapes with an axial shading: its `border-image` bar
 * and a single `background-image` gradient layer (a hairline or a rail). Each is refused (and
 * stays in the photo) unless the writer can draw it exactly and nothing paints over it.
 * A shape carries `edge: 'border-<side>' | 'background'`, which tells hideDrawn what to drop.
 */
function readSectionEdges(section, color, ox, oy, refuse, doc, finishLayer = null) {
	const cs = gcs(section);
	const out = [];
	const r = section.getBoundingClientRect();
	const W = r.width, H = r.height;
	if (!W || !H) return out;
	const why = edgeRefusal(section, cs);
	const bw = ['Top', 'Right', 'Bottom', 'Left'].map((k) => (cs[`border${k}Style`] === 'none' || cs[`border${k}Style`] === 'hidden' ? 0 : px(cs[`border${k}Width`])));
	const candidates = [];

	// A `border-image` gradient with `slice: 1`, stretched: each side shows the image's 1px
	// strip along that side, stretched between the corners. One side only (a bar), along it.
	if (cs.borderImageSource && cs.borderImageSource !== 'none' && bw.some(Boolean)) {
		const on = bw.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
		const g = parseLinearGradient(cs.borderImageSource, color, doc);
		let bad = why || g.refuse || '';
		if (!bad && on.length !== 1) bad = 'edge-sides';
		if (!bad && (cs.borderImageSlice.trim() !== '1' || cs.borderImageWidth.trim() !== '1' || cs.borderImageOutset.trim() !== '0' || !/^stretch( stretch)?$/.test(cs.borderImageRepeat.trim()))) bad = 'edge-border-image';
		const side = on[0];
		// The strip runs along the side, so the gradient must too (90/270deg on top or bottom,
		// 0/180deg on left or right): then it is a function of the long axis alone.
		const horiz = side === 0 || side === 2;
		const a = ((g.angle ?? 180) % 360 + 360) % 360;
		if (!bad && !(horiz ? a === 90 || a === 270 : a === 0 || a === 180)) bad = 'edge-angle';
		if (bad) refuse('refusedShapes', bad);
		else {
			const t = bw[side];
			const len = horiz ? W : H;
			// Image coordinate u (0..len) at slice 1 maps to the destination 1..len-1 stretched over
			// the whole side (the corners are 0 wide: no other side has a border).
			const k = len / (len - 2);
			const at = (u) => (u - 1) * k;
			const [u0, u1] = (horiz ? a === 90 : a === 180) ? [0, len] : [len, 0];
			const rect = [[0, 0, W, t], [W - t, 0, t, H], [0, H - t, W, t], [0, 0, t, H]][side];
			const coords = horiz ? [at(u0), 0, at(u1), 0] : [0, at(u0), 0, at(u1)];
			candidates.push({ edge: `border-${['top', 'right', 'bottom', 'left'][side]}`, rect, coords, g, inset: false });
		}
	}

	// One linear-gradient background layer that does not repeat: a dark slide's hairline, a rail.
	if (/^linear-gradient\(/.test(cs.backgroundImage) && splitTop(cs.backgroundImage).length === 1) {
		const g = parseLinearGradient(cs.backgroundImage, color, doc);
		let bad = why || g.refuse || '';
		const place = bad ? null : bgGradientPlacement(cs, W, H, bw);
		if (!bad && !place) bad = 'edge-bg-geometry';
		// Only an EDGE: a strip flush with one side, the side's full length, and as thin as a bar.
		// A gradient filling the slide is under everything the photo keeps (bullets, underlines,
		// a pointer-events-none image), and a vector drawn over the photo would bury them all.
		if (!bad && place.w > 0 && place.h > 0) {
			const near = (a, b) => Math.abs(a - b) < 0.5;
			const thin = Math.max(2, 0.01 * W);
			const across = near(place.x, 0) && near(place.w, W) && place.h <= thin && (near(place.y, 0) || near(place.y + place.h, H));
			const down = near(place.y, 0) && near(place.h, H) && place.w <= thin && (near(place.x, 0) || near(place.x + place.w, W));
			if (!across && !down) bad = 'edge-bg-not-an-edge';
		}
		if (bad) refuse('refusedShapes', bad);
		else if (place.w > 0 && place.h > 0) {
			const coords = gradientLine(g, place.ix, place.iy, place.iw, place.ih);
			if (!coords) refuse('refusedShapes', 'edge-angle');
			// An inset shadow paints over the background (inside the padding box).
			else candidates.push({ edge: 'background', rect: [place.x, place.y, place.w, place.h], coords, g, inset: true });
		}
	}

	for (const c of candidates) {
		const [x, y, w, h] = c.rect;
		if (edgeCovered(section, cs, { left: r.left + x, top: r.top + y, right: r.left + x + w, bottom: r.top + y + h }, c.inset, finishLayer)) { refuse('refusedShapes', 'edge-covered'); continue; }
		const sx = r.left - ox, sy = r.top - oy;
		const [x0, y0, x1, y1] = c.coords;
		// A BACKGROUND edge sits under everything on the slide, and the geometry above cannot see
		// every way ink reaches it (a scaled shadow, an SVG stroke, a text stroke: the round-3
		// checker). So the photo itself is asked: compose.mjs reads the band's pixels with the edge
		// hidden, and anything there but the slide's own color drops the vector edge and retakes
		// the photo with the edge in it (`inkCheck`). A border bar needs none of this: the section
		// clips its content at the padding box, inside the bar.
		const bg = color(cs.backgroundColor);
		const inkCheck = c.edge === 'background' ? { x, y, w, h, bg, prev: [section.style.getPropertyValue('background-image'), section.style.getPropertyPriority('background-image')] } : null;
		if (inkCheck && (!bg || bg[3] < 0.999)) { refuse('refusedShapes', 'edge-see-through'); continue; }
		out.push({ el: section, edge: c.edge, inkCheck, d: `M${sx + x} ${sy + y}H${sx + x + w}V${sy + y + h}H${sx + x}Z`, mat: [1, 0, 0, 1, 0, 0], clips: [],
			fill: null, grad: { type: 'linear', coords: [sx + x0, sy + y0, sx + x1, sy + y1], space: [1, 0, 0, 1, 0, 0], stops: c.g.stops, alpha: c.g.alpha },
			fop: Number(cs.opacity), stroke: null, sop: 0, sw: 0, rule: 'nonzero' });
	}
	return out;
}

/**
 * The spectrum bar's overlay strips as shapes (an axial shading, or a solid fill for the accent / tone / print
 * strips). A strip left in the page photo sits UNDER every vector the writer draws, so a masthead hairline
 * crossed the bar in the PDF. Drawn as the last shapes, the bar paints over them as it does in the browser.
 * Each shape carries `edge: 'overlay'`, which tells hideDrawn to clear the strip from the photo.
 */
function readBarOverlays(section, color, ox, oy, refuse, doc) {
	const out = [];
	if (edgeRefusal(section, gcs(section))) return out;
	const r = section.getBoundingClientRect();
	const sx = r.left - ox, sy = r.top - oy;
	for (const bar of section.querySelectorAll(':scope > .slide-bar')) {
		const b = bar.getBoundingClientRect();
		if (!(b.width > 0 && b.height > 0)) continue;
		const cs = gcs(bar);
		const x = b.left - r.left, y = b.top - r.top, w = b.width, h = b.height;
		const d = `M${sx + x} ${sy + y}H${sx + x + w}V${sy + y + h}H${sx + x}Z`;
		const base = { el: bar, edge: 'overlay', d, mat: [1, 0, 0, 1, 0, 0], clips: [], fop: Number(cs.opacity), stroke: null, sop: 0, sw: 0, rule: 'nonzero' };
		if (/^linear-gradient\(/.test(cs.backgroundImage) && splitTop(cs.backgroundImage).length === 1) {
			const g = parseLinearGradient(cs.backgroundImage, color, doc);
			const coords = g.refuse ? null : gradientLine(g, x, y, w, h);
			if (!coords) { refuse('refusedShapes', g.refuse || 'overlay-angle'); continue; }
			out.push({ ...base, fill: null, grad: { type: 'linear', coords: [sx + coords[0], sy + coords[1], sx + coords[2], sy + coords[3]], space: [1, 0, 0, 1, 0, 0], stops: g.stops, alpha: g.alpha } });
		} else {
			const c = color(cs.backgroundColor);
			if (!c || c[3] === 0) continue;
			out.push({ ...base, fill: c, grad: null });
		}
	}
	return out;
}

/** Why the section's own edges stay in the photo, whatever paints them ('' when they need not). */
function edgeRefusal(section, cs) {
	if (!ancestry(section, section).plain) return 'edge-transform';
	if (cs.filter !== 'none' || cs.backdropFilter !== 'none') return 'edge-filter';
	if (cs.mixBlendMode !== 'normal' || (cs.backgroundBlendMode && !/^normal(, normal)*$/.test(cs.backgroundBlendMode))) return 'edge-blend-mode';
	if ((cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none')) return 'edge-mask';
	// A rounded or clipped slide (`slide-corners-rounded`) cuts the edge at its corners.
	if (cs.clipPath !== 'none') return 'edge-clip-path';
	if (['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].some((k) => px(cs[`border${k}Radius`]) > 0)) return 'edge-radius';
	if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) return 'edge-outline';
	return '';
}

/**
 * Where a single non-repeating gradient background layer paints, in section px: its image box
 * (x, y, iw, ih: where the gradient line is measured) and the part of it the clip box shows
 * (x, y, w, h after clipping). `null` when its geometry is not one the writer reads.
 */
function bgGradientPlacement(cs, W, H, bw) {
	if (cs.backgroundAttachment !== 'scroll') return null;
	if (!/^no-repeat( no-repeat)?$/.test(cs.backgroundRepeat.trim())) return null;
	const [bt, br, bb, bl] = bw;
	const pad = ['Top', 'Right', 'Bottom', 'Left'].map((k) => px(cs[`padding${k}`]));
	const boxOf = (kind) => (kind === 'border-box' ? [0, 0, W, H]
		: kind === 'padding-box' ? [bl, bt, W - bl - br, H - bt - bb]
			: kind === 'content-box' ? [bl + pad[3], bt + pad[0], W - bl - br - pad[1] - pad[3], H - bt - bb - pad[0] - pad[2]] : null);
	const area = boxOf(cs.backgroundOrigin.trim());
	const clip = boxOf(cs.backgroundClip.trim());
	if (!area || !clip) return null;
	// A length is px or % of its axis; anything else (calc with a percentage, `auto` beside a
	// length on a gradient's other axis is fine) is refused rather than guessed.
	const len = (v, of) => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : /^-?[\d.]+%$/.test(v) ? (parseFloat(v) / 100) * of : v === 'auto' ? of : null);
	const size = cs.backgroundSize.trim();
	if (size === 'cover' || size === 'contain') return null; // a gradient has no intrinsic ratio: both mean the area, but say so explicitly
	const sv = size.split(/\s+/);
	const iw = len(sv[0], area[2]), ih = len(sv[1] ?? 'auto', area[3]);
	if (iw == null || ih == null) return null;
	const pos = cs.backgroundPosition.trim().split(/\s+/);
	if (pos.length !== 2) return null;
	const off = (v, free) => (/^-?[\d.]+%$/.test(v) ? (parseFloat(v) / 100) * free : /^-?[\d.]+px$/.test(v) ? parseFloat(v) : null);
	const ix = off(pos[0], area[2] - iw), iy = off(pos[1], area[3] - ih);
	if (ix == null || iy == null) return null;
	const x = area[0] + ix, y = area[1] + iy;
	const cx0 = Math.max(x, clip[0]), cy0 = Math.max(y, clip[1]);
	const cx1 = Math.min(x + iw, clip[0] + clip[2]), cy1 = Math.min(y + ih, clip[1] + clip[3]);
	return { x: cx0, y: cy0, w: Math.max(0, cx1 - cx0), h: Math.max(0, cy1 - cy0), ix: x, iy: y, iw, ih };
}

/**
 * CSS's gradient line for `angle` in a w x h box at (x, y): it passes through the centre, and
 * is long enough that the corners are at 0% and 100%. Returns [x0, y0, x1, y1].
 */
function gradientLine(g, x, y, w, h) {
	if (g.angle == null) return null;
	const t = (g.angle * Math.PI) / 180;
	const s = Math.sin(t), c = Math.cos(t);
	const L = Math.abs(w * s) + Math.abs(h * c);
	const cx = x + w / 2, cy = y + h / 2;
	return [cx - (s * L) / 2, cy + (c * L) / 2, cx + (s * L) / 2, cy - (c * L) / 2];
}

/** Split a CSS value on its top-level commas (none inside parentheses). */
function splitTop(v) {
	const out = [];
	let depth = 0, start = 0;
	for (let i = 0; i < v.length; i++) {
		if (v[i] === '(') depth++;
		else if (v[i] === ')') depth--;
		else if (v[i] === ',' && depth === 0) { out.push(v.slice(start, i).trim()); start = i + 1; }
	}
	out.push(v.slice(start).trim());
	return out;
}

/** Split on top-level whitespace. */
function splitSpaces(v) {
	const out = [];
	let depth = 0, cur = '';
	for (const ch of v.trim()) {
		if (ch === '(') depth++;
		else if (ch === ')') depth--;
		if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += ch;
	}
	if (cur) out.push(cur);
	return out;
}

const LEGACY_COLOR = /^(rgba?\(|#|[a-z]+$)/i;
const ANGLE = /^(-?[\d.]+)(deg|grad|rad|turn)$/;
const SIDE_ANGLE = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270 };

/**
 * A computed `linear-gradient(…)` (not repeating) as `{ angle, stops: [{o, c}], alpha }`
 * with offsets 0..1 along the gradient line, or `{ refuse }`. Stops between two colors CSS
 * interpolates in a space other than sRGB (an `in <space>`, or any non-legacy color such as
 * the oklab that `color-mix` computes to) are sampled through the browser's own `color-mix`
 * in that space, so the PDF's sRGB ramp follows the curve the screen paints.
 */
function parseLinearGradient(value, color, doc) {
	// The canvas color reader answers black for a string it cannot parse, so every color is
	// checked by the browser first: a stop position the parser did not split off (`calc(…)`)
	// would otherwise draw as a black stop.
	const isColor = (c) => doc.defaultView.CSS.supports('color', c);
	const m = value.trim().match(/^linear-gradient\((.*)\)$/s);
	if (!m) return { refuse: 'edge-gradient' };
	const args = splitTop(m[1]);
	let angle = 180, space = '';
	const head = args[0];
	const inM = head.match(/(?:^|\s)in\s+(.+)$/);
	const dirPart = (inM ? head.slice(0, inM.index) : head).trim();
	if (inM || ANGLE.test(dirPart) || /^to\s/.test(dirPart) || dirPart === '') {
		if (inM && dirPart === '' && !/^in\s/.test(head)) return { refuse: 'edge-gradient' };
		if (inM) space = inM[1].trim();
		if (dirPart) {
			const a = dirPart.match(ANGLE);
			if (a) angle = Number(a[1]) * { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 }[a[2]];
			else if (dirPart in SIDE_ANGLE) angle = SIDE_ANGLE[dirPart];
			else return { refuse: 'edge-angle' }; // a corner (`to top right`) depends on the box's ratio
		}
		args.shift();
	}
	const raw = [];
	for (const a of args) {
		const toks = splitSpaces(a);
		const pos = [];
		while (toks.length > 1 && /^-?[\d.]+(%|px)$/.test(toks.at(-1))) pos.unshift(toks.pop());
		if (!toks.length || /^-?[\d.]+(%|px)$/.test(toks[0]) && toks.length === 1) return { refuse: 'edge-gradient-hint' };
		const cstr = toks.join(' ');
		if (!isColor(cstr)) return { refuse: 'edge-gradient-color' };
		const c = color(cstr);
		if (!c) return { refuse: 'edge-gradient-color' };
		if (pos.some((p) => p.endsWith('px'))) return { refuse: 'edge-gradient-px' };
		const ps = pos.map((p) => parseFloat(p) / 100);
		if (!ps.length) raw.push({ cstr, c, o: null });
		for (const o of ps) raw.push({ cstr, c, o });
	}
	if (raw.length < 2) return { refuse: 'edge-gradient' };
	if (raw.some((s) => Math.abs(s.c[3] - raw[0].c[3]) > 0.004)) return { refuse: 'gradient-alpha' };
	// CSS's fix-up: first and last default to 0 and 1, each at least the one before, and a run
	// with no position spreads evenly between its neighbours.
	if (raw[0].o == null) raw[0].o = 0;
	if (raw.at(-1).o == null) raw.at(-1).o = 1;
	for (let i = 1; i < raw.length; i++) if (raw[i].o != null) raw[i].o = Math.max(raw[i].o, ...raw.slice(0, i).filter((s) => s.o != null).map((s) => s.o));
	for (let i = 1; i < raw.length; i++) {
		if (raw[i].o != null) continue;
		let j = i;
		while (raw[j].o == null) j++;
		const a = raw[i - 1].o, b = raw[j].o;
		for (let k = i; k < j; k++) raw[k].o = a + ((b - a) * (k - i + 1)) / (j - i + 1);
	}
	const legacy = !space && raw.every((s) => LEGACY_COLOR.test(s.cstr));
	if (!space && !legacy) space = 'oklab';
	const stops = [];
	for (let i = 0; i < raw.length; i++) {
		stops.push({ o: raw[i].o, c: raw[i].c.slice(0, 3) });
		if (!legacy && i < raw.length - 1 && raw[i + 1].o > raw[i].o) {
			// Eight samples a segment follow the screen's curve to within about 6 levels (measured on
			// indaco's `spectrum-mono` bar). Chrome's own PDF printer blends these stops in plain
			// sRGB instead, about 20 levels off the screen; the writer follows the screen.
			for (let k = 1; k < 8; k++) {
				const p = k / 8;
				const mix = `color-mix(in ${space}, ${raw[i].cstr}, ${raw[i + 1].cstr} ${(p * 100).toFixed(3)}%)`;
				const mid = isColor(mix) && color(mix);
				if (!mid) return { refuse: 'edge-gradient-space' };
				stops.push({ o: raw[i].o + p * (raw[i + 1].o - raw[i].o), c: mid.slice(0, 3) });
			}
		}
	}
	return { angle, stops, alpha: raw[0].c[3] };
}

/**
 * Does anything paint over the section's edge band (`band`, in viewport px)? An inset shadow
 * when the edge is the background, the section's own positioned pseudo-elements, and any
 * descendant (or its pseudo-element) whose ink can reach the band.
 */
function edgeCovered(section, cs, band, isBackground, finishLayer = null) {
	const overlap = (q) => q.right > band.left && q.left < band.right && q.bottom > band.top && q.top < band.bottom;
	if (isBackground && cs.boxShadow !== 'none') {
		// An inset shadow paints over the background, inside the padding box. One that neither
		// spreads, blurs nor offsets toward the band leaves it alone (a left tone rail on the top
		// hairline); anything else is the conservative answer.
		for (const sh of splitTop(cs.boxShadow)) {
			if (!/\binset\b/.test(sh)) continue;
			const nums = (sh.replace(/rgba?\([^)]*\)|[a-z]+\([^)]*\)/gi, '').match(/-?[\d.]+px/g) || []).map(parseFloat);
			const [dx = 0, dy = 0, blur = 0, spread = 0] = nums;
			if (blur > 0 || spread > 0) return true;
			const sr = section.getBoundingClientRect();
			// A pure offset paints a strip dx wide along the left (or right), dy along the top (or bottom).
			const strips = [];
			if (dx > 0) strips.push({ left: sr.left, right: sr.left + dx, top: sr.top, bottom: sr.bottom });
			if (dx < 0) strips.push({ left: sr.right + dx, right: sr.right, top: sr.top, bottom: sr.bottom });
			if (dy > 0) strips.push({ left: sr.left, right: sr.right, top: sr.top, bottom: sr.top + dy });
			if (dy < 0) strips.push({ left: sr.left, right: sr.right, top: sr.bottom + dy, bottom: sr.bottom });
			if (strips.some(overlap)) return true;
		}
	}
	// GEOMETRY, not a hit test. Every descendant paints above the section's own background and
	// border, so the question is only whether its ink can reach the band. A hit test sees boxes,
	// and missed what paints outside one or carries no box of its own: an outer shadow, an
	// outline or a drop-shadow reaching the edge, a list marker, an underline, a
	// pointer-events-none image (the checker's pass, 2026-10-05).
	const pseudoPaints = (ps) => ps.content && ps.content !== 'none' && ps.content !== 'normal' && (paintsBox(ps) || !/^["']{2}$/.test(ps.content));
	for (const pseudo of ['::before', '::after']) {
		const ps = gcs(section, pseudo);
		// The section's in-flow pseudo sits in its content box, clear of the edge.
		if (pseudoPaints(ps) && (ps.position === 'absolute' || ps.position === 'fixed') && overlap(inkRect(pseudoRect(section, ps), ps, true))) return true;
	}
	for (const el of section.querySelectorAll('*')) {
		if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
		const ecs = gcs(el);
		if (ecs.display === 'none') continue;
		// A finish layer the writer draws as vectors (its own layers, and the mark and edge it draws) is under the edge in the PDF.
		const drawn = finishLayer?.hide.find((h) => h.el === el);
		const drawnFinishLayer = !!drawn?.image;
		for (const pseudo of ['::before', '::after']) {
			const ps = gcs(el, pseudo);
			if (!pseudoPaints(ps) || drawn?.pseudos.includes(pseudo)) continue;
			const q = ps.position === 'absolute' || ps.position === 'fixed' ? pseudoRect(el, ps) : el.getBoundingClientRect();
			if (overlap(inkRect(q, ps, true))) return true;
		}
		if (ecs.visibility !== 'visible') continue;
		const ownText = [...el.childNodes].some((nn) => nn.nodeType === 3 && nn.textContent.trim());
		if (ownText) { const t = textInk(el, ecs); if (t && overlap(inkRect(t, ecs))) return true; }
		const mayPaint = ownText || (paints(el) && !drawnFinishLayer) || ecs.display === 'list-item' || ['IFRAME', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'OBJECT', 'EMBED'].includes(el.tagName);
		let box = el.getBoundingClientRect();
		// An `<svg>` that does not clip paints wherever its shapes are, inside its box or not.
		if (el.tagName.toLowerCase() === 'svg' && ecs.overflow === 'visible') {
			for (const k of el.querySelectorAll('*')) {
				const q = k.getBoundingClientRect();
				if (q.width || q.height) box = { left: Math.min(box.left, q.left), top: Math.min(box.top, q.top), right: Math.max(box.right, q.right), bottom: Math.max(box.bottom, q.bottom) };
			}
		}
		if (mayPaint && overlap(inkRect(box, ecs))) return true;
	}
	return false;
}

/**
 * A box grown by whatever it paints OUTSIDE itself: an outline, an outer box-shadow, a
 * drop-shadow or blur filter, a text shadow. A list marker hangs outside its item's box too,
 * by about a line's height; the box is grown by one font size for it.
 */
function inkRect(r, cs, isPseudo = false) {
	let grow = 0;
	if (cs.outlineStyle && cs.outlineStyle !== 'none') grow = Math.max(grow, px(cs.outlineWidth) + Math.max(0, px(cs.outlineOffset)));
	const shadowReach = (list) => {
		let m = 0;
		for (const sh of splitTop(list)) {
			if (/\binset\b/.test(sh)) continue;
			const n = (sh.replace(/[a-z-]+\([^)]*\)/gi, '').match(/-?[\d.]+px/g) || []).map((v) => Math.abs(parseFloat(v)));
			m = Math.max(m, Math.max(n[0] || 0, n[1] || 0) + (n[2] || 0) + (n[3] || 0));
		}
		return m;
	};
	if (cs.boxShadow && cs.boxShadow !== 'none') grow = Math.max(grow, shadowReach(cs.boxShadow));
	if (cs.textShadow && cs.textShadow !== 'none') grow = Math.max(grow, shadowReach(cs.textShadow));
	if (cs.filter && cs.filter !== 'none') {
		for (const m of cs.filter.matchAll(/(drop-shadow|blur)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
			const n = (m[2].replace(/[a-z-]+\([^)]*\)/gi, '').match(/-?[\d.]+px/g) || []).map((v) => Math.abs(parseFloat(v)));
			grow = Math.max(grow, m[1] === 'blur' ? 3 * (n[0] || 0) : Math.max(n[0] || 0, n[1] || 0) + 3 * (n[2] || 0));
		}
	}
	if (cs.borderImageSource && cs.borderImageSource !== 'none') grow = Math.max(grow, ...cs.borderImageOutset.split(/\s+/).map((v) => (/px$/.test(v) ? px(v) : px(v) * px(cs.borderTopWidth))));
	// A PSEUDO-element's offsets, margins and transform move its ink off the box `pseudoRect`
	// computes (`translateY(-50%)` lifts it half its height; a relative `top: -8px` lifts it 8px),
	// so they grow it (the checker, 2026-10-06). An element's own rect, and its text's, already
	// include all three: growing those refused a pill's line of text for its own transform.
	if (isPseudo) {
		if (cs.position === 'relative' || cs.position === 'sticky') grow += ['top', 'right', 'bottom', 'left'].reduce((m, k) => Math.max(m, Math.abs(px(cs[k]))), 0);
		grow += ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'].reduce((m, k) => Math.max(m, Math.abs(px(cs[k]))), 0);
		if (cs.transform && cs.transform !== 'none') {
			// A pure translate moves the box by exactly its offsets (the computed matrix resolves
			// a percentage); anything else (a rotation, a scale) may reach as far as the box is big.
			const m = parseMatrix(cs.transform);
			// The reach is the PSEUDO's own size where it is known: an in-flow pseudo is measured
			// at its host's box, and a 92px rotated marker on a 3456px list refused the whole slide.
			const size = /px$/.test(cs.width) && /px$/.test(cs.height) ? Math.max(px(cs.width), px(cs.height)) : Math.max(r.right - r.left, r.bottom - r.top);
			grow += m && m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 ? Math.max(Math.abs(m[4]), Math.abs(m[5])) : size;
		}
	}
	// An outside list marker hangs to the LEFT of the item, on its first line: grow that side only,
	// and only when there is a marker (`list-style: none` draws none).
	const marker = cs.display === 'list-item' && cs.listStylePosition !== 'inside' && (cs.listStyleType !== 'none' || cs.listStyleImage !== 'none');
	const left = marker ? Math.max(grow, px(cs.fontSize) * 1.5) : grow;
	return { left: r.left - left, top: r.top - grow, right: r.right + grow, bottom: r.bottom + grow };
}

/**
 * Where an element's own text can put ink: the union of its text nodes' line boxes (a
 * `display: contents` element has no box of its own), grown by however far a glyph can stand
 * out of a line box shorter than the font (`line-height: 0` paints the glyphs half an em above
 * and below a zero-height line).
 */
function textInk(el, cs) {
	let box = null;
	const range = el.ownerDocument.createRange();
	for (const n of el.childNodes) {
		if (n.nodeType !== 3 || !n.textContent.trim()) continue;
		range.selectNodeContents(n);
		for (const q of range.getClientRects()) box = box ? { left: Math.min(box.left, q.left), top: Math.min(box.top, q.top), right: Math.max(box.right, q.right), bottom: Math.max(box.bottom, q.bottom) } : { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
	}
	if (!box) return null;
	const fs = px(cs.fontSize);
	const lh = cs.lineHeight === 'normal' ? fs * 1.2 : px(cs.lineHeight);
	const grow = Math.max(1, (fs * 1.2 - lh) / 2 + 1);
	return { left: box.left - grow, top: box.top - grow, right: box.right + grow, bottom: box.bottom + grow };
}

/**
 * An inline chip's fill, when it can be drawn as a vector at its live box; `{}` when the element
 * is not a chip, `{ why }` when it is one that must stay in the photo. A chip is placed by the
 * text flow (inline-level, or a flex / grid item beside its parent's own text), paints one solid fill, holds nothing but text the PDF draws (every word of it), sits on one
 * line, and nothing paints over it. Its border, if any, must be drawable too: a fill and border
 * split between the photo and the vectors would come apart under exactly the camera drift this
 * exists to beat.
 */
function chipOf(el, cs, sides, section, color, drawnWords, overlays, doc) {
	// Placed by text: inline-level, or a flex / grid item beside a run of its parent's own text
	// (the kpi caption row is a flex line, so its pill computes to `display: flex`, blockified,
	// and still sits wherever the caption's anonymous text item ends).
	const parent = el.parentElement;
	const besideText = !!parent && /^(inline-)?(flex|grid)$/.test(gcs(parent).display) && [...parent.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
	if (!/^inline(-block|-flex|-grid)?$/.test(cs.display) && !besideText) return {};
	if (cs.backgroundImage !== 'none') return {};
	const fill = color(cs.backgroundColor);
	if (!fill) return {};
	if (el.children.length) return {};
	const want = (el.textContent.match(/\S+/g) || []).length;
	if (!want) return {};
	if (drawnWords.get(el) !== want) return { why: 'text' };
	if (el.getClientRects().length !== 1) return { why: 'wrapped' };
	const r = el.getBoundingClientRect();
	if (!r.width || !r.height) return {};
	const anc = ancestry(el, section);
	if (!anc.plain) return { why: 'transform' };
	if (anc.opacity < 0.999) return { why: 'opacity' };
	if (cs.boxShadow !== 'none') return { why: 'shadow' };
	if (cs.filter !== 'none' || cs.backdropFilter !== 'none' || cs.mixBlendMode !== 'normal') return { why: 'effect' };
	if ((cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') || cs.clipPath !== 'none') return { why: 'mask' };
	if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) return { why: 'outline' };
	const clip = cs.backgroundClip;
	if (clip !== 'border-box' && clip !== 'padding-box') return { why: 'clip' };
	const radius = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => cs[`border${k}Radius`]);
	if (radius.some((v) => v.includes('%') || /\s/.test(v.trim()))) return { why: 'radius' };
	for (const pseudo of ['::before', '::after']) {
		const ps = gcs(el, pseudo);
		if (ps.content && ps.content !== 'none' && ps.content !== 'normal') return { why: 'pseudo' };
	}
	if (sides.some((s) => s.on) && borderRefusal(el, cs, sides, section)) return { why: 'border' };
	// A text decoration is not drawn: it stays in the photo, painted by whichever element
	// declares it (a link around the chip, as high as <body>), and the fill would bury it.
	for (let e = el; e && e !== section.parentElement; e = e.parentElement) {
		if (gcs(e).textDecorationLine !== 'none') return { why: 'decoration' };
	}
	// Covered: the overlay model's test (a 4x4 grid, every positioned painting box that meets the
	// chip, an ancestor's positioned pseudo), plus points along the edges and corners, where a
	// badge can overlap a chip without reaching any interior sample. A hit ABOVE the chip that
	// paints, or carries text, is over it.
	if (overlays.covers(r, el)) return { why: 'covered' };
	for (const fx of [0.03, 0.2, 0.5, 0.8, 0.97]) for (const fy of [0.03, 0.2, 0.5, 0.8, 0.97]) {
		for (const hit of doc.elementsFromPoint(r.left + fx * r.width, r.top + fy * r.height)) {
			// The chip, or an ancestor (a rounded corner's point falls outside the chip, onto the
			// row that holds it): everything from here down is beneath the chip.
			if (hit === el || hit.contains(el)) break;
			if (paints(hit) || [...hit.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return { why: 'covered' };
		}
	}
	return { fill, inset: clip === 'padding-box' };
}

/**
 * A check as vector shapes: `{ shapes }`, `{ why }` when it is a check that stays in the photo, or
 * `{}` when `host` paints no check.
 *
 * The disc is the host's own box or its `::before` (checklist rows): a circle with a solid fill
 * and rings made of box-shadows that only SPREAD (no offset, no blur), which is how every check
 * style draws its rim, signal and hollow rings (lib/plugins/checks/checks.styles.css). The mark
 * is the host's `::after`, a `--mark-*` mask: since #2978 each is a bare `<svg><path/></svg>`,
 * so its path is drawn as it stands, placed the way the mask is.
 *
 * The PPTX/ODP reader lifts the same marks (docs/src/lib/calco/reader.ts `markOf`) and follows
 * the same placement rules. It cannot share this code: calco's reader is serialized into the page
 * as source and imports nothing, by design (its header).
 */
function checkOf(host, section, color, drawnWords, overlays, doc, ox, oy) {
	const hcs = gcs(host);
	if (hcs.display === 'none' || hcs.visibility !== 'visible') return {};
	const before = gcs(host, '::before');
	if (isPseudoOn(before) && before.visibility !== 'visible') return {};
	const which = isPseudoOn(before) ? 'before' : 'self';
	// Pseudo-element text is never drawn; a disc that carries some (a counter badge) stays in the photo.
	if (which === 'before' && !/^["']{2}$/.test(before.content)) return { why: 'content' };
	const dcs = which === 'before' ? before : hcs;
	let rect;
	if (which === 'before') {
		if (dcs.position !== 'absolute') return { why: 'geometry' };
		const t = pseudoTranslation(dcs);
		if (!t) return { why: 'transform' };
		const q = pseudoRect(host, dcs);
		rect = { left: q.left + t[0], top: q.top + t[1], width: q.right - q.left, height: q.bottom - q.top };
	} else {
		const q = host.getBoundingClientRect();
		rect = { left: q.left, top: q.top, width: q.width, height: q.height };
	}
	const disc = discOf(dcs, rect, color);
	if (!disc) return {};
	if (disc.why) return { why: disc.why };
	const anc = ancestry(host, section);
	if (!anc.plain) return { why: 'transform' };
	// A pseudo-element's offsets and size are CSS px while its containing block's rect is on the screen,
	// so under a scale (or a CSS zoom) pseudoRect mixes the two spaces and the mark lands small and off.
	if (Math.abs(anc.scale - 1) > 1e-6) return { why: 'scale' };
	// The parts overlap (an inset ring over the fill, the mark over both), so a see-through group,
	// which the browser composites once and fades, cannot be drawn as parts.
	if (anc.opacity < 0.999) return { why: 'opacity' };
	if (hcs.filter !== 'none' || hcs.backdropFilter !== 'none' || hcs.mixBlendMode !== 'normal' || hcs.clipPath !== 'none') return { why: 'effect' };
	if ((hcs.maskImage && hcs.maskImage !== 'none') || (hcs.webkitMaskImage && hcs.webkitMaskImage !== 'none')) return { why: 'effect' };
	if (which === 'before' && (dcs.filter !== 'none' || dcs.mixBlendMode !== 'normal' || dcs.clipPath !== 'none' || Number(dcs.opacity) < 0.999)) return { why: 'effect' };
	// Hiding a disc host hides what it holds. Its words must all be drawn (or clipped out of view,
	// as a matrix cell's label is), and it may hold no element.
	if (which === 'self') {
		if (host.children.length) return { why: 'content' };
		const want = (host.textContent.match(/\S+/g) || []).length;
		const indent = hcs.textIndent;
		const clipped = hcs.overflow !== 'visible' && (indent.endsWith('%') ? parseFloat(indent) >= 100 : parseFloat(indent) >= rect.width);
		if (want && drawnWords.get(host) !== want && !clipped) return { why: 'content' };
	}
	const after = gcs(host, '::after');
	let mark = null;
	if (isPseudoOn(after) && after.visibility === 'visible') {
		if (!/^["']{2}$/.test(after.content)) return { why: 'mark-content' };
		if (after.position !== 'absolute') return { why: 'mark-geometry' };
		const t = pseudoTranslation(after);
		if (!t) return { why: 'mark-transform' };
		if (after.filter !== 'none' || after.mixBlendMode !== 'normal' || after.clipPath !== 'none' || Number(after.opacity) < 0.999) return { why: 'mark-effect' };
		const q = pseudoRect(host, after);
		mark = markOf(after, { x: q.left + t[0], y: q.top + t[1], w: q.right - q.left, h: q.bottom - q.top }, color, doc);
		if (!mark) return { why: 'mark' };
	}
	// Covered: anything above the painted disc, rim included, keeps the whole check in the photo.
	const R = disc.r + disc.reach * anc.scale;
	const box = { left: disc.cx - R, top: disc.cy - R, right: disc.cx + R, bottom: disc.cy + R, width: 2 * R, height: 2 * R };
	if (overlays.covers(box, host)) return { why: 'covered' };
	for (const fx of [0.15, 0.5, 0.85]) for (const fy of [0.15, 0.5, 0.85]) {
		for (const hit of doc.elementsFromPoint(box.left + fx * box.width, box.top + fy * box.height)) {
			if (hit === host || hit.contains(host)) break;
			if (paints(hit) || [...hit.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return { why: 'covered' };
		}
	}
	const clips = htmlClips(host, section, ox, oy);
	const I = [1, 0, 0, 1, 0, 0];
	const cx = disc.cx - ox, cy = disc.cy - oy;
	const ring = (r0, r1) => circlePath(cx, cy, r1) + (r0 > 0 ? circlePath(cx, cy, r0) : '');
	const shape = (d, fill, rule) => ({ el: host, check: which, d, mat: I, clips, fill, grad: null, fop: 1, stroke: null, sop: 0, sw: 0, rule });
	const out = [];
	// The browser paints outer shadows under the fill and inset shadows over it, each list from its
	// last entry up, so the first shadow named is on top.
	// Under an opaque fill an outer ring is drawn as a whole disc: an annulus that only meets the fill
	// leaves the two edges abutting, and a viewer's anti-aliasing shows a faint seam between them.
	const solid = disc.fill && disc.fill[3] >= 0.999;
	for (const s of disc.outer.slice().reverse()) out.push(shape(ring(solid ? 0 : disc.r, disc.r + s.w * anc.scale), s.c, 'evenodd'));
	if (disc.fill) out.push(shape(circlePath(cx, cy, disc.r), disc.fill, 'nonzero'));
	for (const s of disc.inset.slice().reverse()) out.push(shape(ring(Math.max(0, disc.r - s.w * anc.scale), disc.r), s.c, 'evenodd'));
	if (mark) {
		// The mask clips the mark to its own box.
		const b = mark.box;
		const markClips = [...clips, [{ d: `M${b.x - ox} ${b.y - oy}H${b.x + b.w - ox}V${b.y + b.h - oy}H${b.x - ox}Z`, mat: I }]];
		const mat = [mark.mat[0], 0, 0, mark.mat[3], mark.mat[4] - ox, mark.mat[5] - oy];
		out.push({ el: host, check: which, d: mark.d, mat, clips: markClips, fill: mark.fill, grad: null, fop: 1,
			stroke: mark.stroke, sop: 1, sw: mark.sw, cap: mark.cap, join: mark.join, rule: 'nonzero' });
	}
	return { shapes: out };
}

/**
 * A spark's end dot (`.fey-spark-dot`, lib/plugins/sparks): a filled circle over the spark's line. `{ shape }`, or
 * `{ why }` when it stays in the photo. Drawn over the line as a vector, it no longer keeps the line in the photo.
 */
function dotOf(el, section, color, ox, oy, doc) {
	const cs = gcs(el);
	if (cs.display === 'none' || cs.visibility !== 'visible') return {};
	const q = el.getBoundingClientRect();
	const disc = discOf(cs, { left: q.left, top: q.top, width: q.width, height: q.height }, color);
	if (!disc) return {};
	if (disc.why) return { why: disc.why };
	if (disc.outer.length || disc.inset.length || !disc.fill) return { why: 'paint' };
	const anc = ancestry(el, section);
	if (!anc.plain) return { why: 'transform' };
	if (el.children.length || el.textContent.trim()) return { why: 'content' };
	if (cs.filter !== 'none' || cs.mixBlendMode !== 'normal' || cs.clipPath !== 'none' || isPseudoOn(gcs(el, '::before')) || isPseudoOn(gcs(el, '::after'))) return { why: 'effect' };
	if (anc.opacity < 0.999) return { why: 'opacity' };
	// Covered (a redaction bar, a scrim, a stacked card): the dot stays in the photo, under it, with its line. The dot
	// opts out of clicks (`pointer-events: none`), so a hit test would pass through it to the line it sits on; it
	// takes clicks for this one test, as textCovered does for text.
	const prior = [el.style.getPropertyValue('pointer-events'), el.style.getPropertyPriority('pointer-events')];
	el.style.setProperty('pointer-events', 'auto', 'important');
	let covered = false;
	try {
		for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) {
			for (const hit of doc.elementsFromPoint(q.left + fx * q.width, q.top + fy * q.height)) {
				if (hit === el || hit.contains(el)) break;
				if (paints(hit) || [...hit.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) covered = true;
			}
		}
	} finally {
		if (prior[0]) el.style.setProperty('pointer-events', prior[0], prior[1]);
		else el.style.removeProperty('pointer-events');
	}
	if (covered) return { why: 'covered' };
	for (let a = el.parentElement; a && a !== section; a = a.parentElement) {
		for (const pseudo of ['::after', '::before']) {
			const ps = gcs(a, pseudo);
			if (isPseudoOn(ps) && ps.position !== 'static' && paintsBox(ps)) {
				// Stacked below the dot: a `::before` paints before the dot in tree order, and a lower z-index paints
				// under it (the spark's own frame, at 0 under the dot's 1).
				const below = ps.zIndex === 'auto' ? pseudo === '::before' : cs.zIndex !== 'auto' && Number(cs.zIndex) > Number(ps.zIndex);
				if (below) continue;
				const r = pseudoRect(a, ps);
				if (r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) return { why: 'covered' };
			}
		}
	}
	return { shape: { el, dot: true, d: circlePath(disc.cx - ox, disc.cy - oy, disc.r), mat: [1, 0, 0, 1, 0, 0], clips: htmlClips(el, section, ox, oy),
		fill: disc.fill, grad: null, fop: anc.opacity, stroke: null, sop: 0, sw: 0, rule: 'nonzero' } };
}

/**
 * An avatar's tile (`.fey-avatar`, lib/plugins/avatars): the colored ground behind the face, a rounded box
 * whose only content is the face's SVG, and its optional ring (`::after`, a border over the face). `{ fill, ring }`
 * as shapes, or `{ why }`. The fill is drawn before the face and leaves the photo by its background color; the
 * ring is drawn after it and leaves by `data-pc-mark`.
 */
function tileOf(el, section, color, overlays, _doc, ox, oy) {
	const cs = gcs(el);
	if (cs.display === 'none' || cs.visibility !== 'visible') return {};
	const fill = color(cs.backgroundColor);
	if (cs.backgroundImage !== 'none') return { why: 'image' };
	const anc = ancestry(el, section);
	if (!anc.plain) return { why: 'transform' };
	// The face is drawn over the fill, so a see-through tile (fill and face fading together) is one group.
	if (anc.opacity < 0.999) return { why: 'opacity' };
	if (cs.boxShadow !== 'none' || cs.filter !== 'none' || cs.mixBlendMode !== 'normal' || cs.clipPath !== 'none') return { why: 'effect' };
	if (['Top', 'Right', 'Bottom', 'Left'].some((k) => px(cs[`border${k}Width`]) > 0 && cs[`border${k}Style`] !== 'none')) return { why: 'border' };
	if ([...el.children].some((c) => c.tagName.toLowerCase() !== 'svg') || el.textContent.trim()) return { why: 'content' };
	const q = el.getBoundingClientRect();
	if (!q.width || !q.height) return {};
	const radius = (v, side) => (String(v).trim().endsWith('%') ? (parseFloat(v) / 100) * side : px(v));
	const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => {
		const v = cs[`border${k}Radius`];
		if (/\s/.test(v.trim())) return NaN; // elliptical: not modeled
		return radius(v, Math.min(q.width, q.height));
	});
	if (radii.some(Number.isNaN)) return { why: 'radius' };
	if (overlays.covers(q, el)) return { why: 'covered' };
	const x = q.left - ox, y = q.top - oy;
	const out = {};
	const clips = htmlClips(el, section, ox, oy);
	if (fill) out.fill = { el, tile: true, d: roundedRectPath(x, y, q.width, q.height, radii), mat: [1, 0, 0, 1, 0, 0], clips, fill, grad: null, fop: 1, stroke: null, sop: 0, sw: 0, rule: 'nonzero' };
	const after = gcs(el, '::after');
	const bw = px(after.borderTopWidth), ink = color(after.borderTopColor);
	if (isPseudoOn(after) && after.visibility === 'visible' && bw > 0 && ink && after.borderTopStyle === 'solid') {
		// The ring is the tile's own box inset by its border (`inset: 0; border-radius: inherit`).
		if (after.position !== 'absolute' || ['top', 'right', 'bottom', 'left'].some((k) => px(after[k]))) return { why: 'ring' };
		const inner = radii.map((v) => Math.max(0, v - bw));
		out.ring = { el, pseudoMark: 'after', d: roundedRectPath(x, y, q.width, q.height, radii) + roundedRectPath(x + bw, y + bw, q.width - 2 * bw, q.height - 2 * bw, inner),
			mat: [1, 0, 0, 1, 0, 0], clips, fill: ink, grad: null, fop: Number(after.opacity), stroke: null, sop: 0, sw: 0, rule: 'evenodd' };
	}
	return out;
}

/**
 * A pseudo-element painted through a `--shape-*` or `--mark-*` mask (the recommended card's spark, a step's
 * chevron): its path, as `markOf` reads it, in the pseudo's ink. `{ shape }`, or `{ why }` when the mark stays in
 * the photo. One shape, so a pseudo's own opacity is drawn as the shape's.
 */
function maskedMarkOf(host, which, section, color, doc, ox, oy) {
	const ps = gcs(host, which);
	const masked = (ps.maskImage && ps.maskImage !== 'none') || (ps.webkitMaskImage && ps.webkitMaskImage !== 'none');
	if (!masked || !isPseudoOn(ps) || ps.visibility !== 'visible') return {};
	if (!/^["']{2}$/.test(ps.content)) return { why: 'content' };
	// An in-flow pseudo stays in the photo, as it always did, and unreported: there are many and none is soft text.
	if (ps.position !== 'absolute') return {};
	// Below its host's own paint (a negative z-index): drawn over the photo, it would show through the host's fill.
	if (ps.zIndex !== 'auto' && Number(ps.zIndex) < 0) return { why: 'below' };
	const tr = pseudoTranslation(ps);
	if (!tr) return { why: 'transform' };
	if (ps.filter !== 'none' || ps.mixBlendMode !== 'normal' || ps.clipPath !== 'none' || ps.boxShadow !== 'none') return { why: 'effect' };
	if (['Top', 'Right', 'Bottom', 'Left'].some((k) => px(ps[`border${k}Width`]) > 0 && ps[`border${k}Style`] !== 'none')) return { why: 'border' };
	const anc = ancestry(host, section);
	if (!anc.plain || Math.abs(anc.scale - 1) > 1e-6) return { why: 'transform' };
	// Inside a see-through group the browser fades the group once; drawn over the photo the mark would blend twice.
	if (anc.opacity < 0.999) return { why: 'opacity' };
	const q = pseudoRect(host, ps);
	const box = { x: q.left + tr[0], y: q.top + tr[1], w: q.right - q.left, h: q.bottom - q.top };
	if (!(box.w > 0 && box.h > 0)) return {};
	const mark = markOf(ps, box, color, doc);
	if (!mark) return { why: 'mask' };
	// Covered: anything above the host's pseudo (a hit test returns the host for its own pseudo-elements).
	for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) {
		for (const hit of doc.elementsFromPoint(box.x + fx * box.w, box.y + fy * box.h)) {
			if (hit === host || hit.contains(host)) break;
			if (paints(hit) || [...hit.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return { why: 'covered' };
		}
	}
	const I = [1, 0, 0, 1, 0, 0];
	const b = mark.box;
	const clips = [...htmlClips(host, section, ox, oy), [{ d: `M${b.x - ox} ${b.y - oy}H${b.x + b.w - ox}V${b.y + b.h - oy}H${b.x - ox}Z`, mat: I }]];
	// The host's own overflow clips its pseudo too (the recommended card is `overflow: hidden`).
	const hcs = gcs(host);
	if (hcs.overflow !== 'visible') { const r = host.getBoundingClientRect(); clips.push([{ d: `M${r.left - ox} ${r.top - oy}H${r.right - ox}V${r.bottom - oy}H${r.left - ox}Z`, mat: I }]); }
	return { shape: { el: host, pseudoMark: which === '::before' ? 'before' : 'after', d: mark.d, mat: [mark.mat[0], 0, 0, mark.mat[3], mark.mat[4] - ox, mark.mat[5] - oy], clips,
		fill: mark.fill, grad: null, fop: Number(ps.opacity), stroke: mark.stroke, sop: Number(ps.opacity), sw: mark.sw, cap: mark.cap, join: mark.join, rule: 'nonzero' } };
}

const isPseudoOn = (ps) => !!ps.content && ps.content !== 'none' && ps.content !== 'normal' && ps.display !== 'none';

/** A pseudo-element's transform as a translation `[x, y]`, or null for anything else. */
function pseudoTranslation(ps) {
	// The individual `translate`, `rotate` and `scale` properties move a box without touching `transform`.
	if ([ps.translate, ps.rotate, ps.scale].some((v) => v && v !== 'none')) return null;
	const m = parseMatrix(ps.transform);
	if (!m || Math.abs(m[0] - 1) > 1e-6 || Math.abs(m[3] - 1) > 1e-6 || Math.abs(m[1]) > 1e-6 || Math.abs(m[2]) > 1e-6) return null;
	return [m[4], m[5]];
}

/** A full circle as path data. */
const circlePath = (cx, cy, r) => `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;

/** Split a computed list on its top-level commas (a color function holds commas of its own). */
function splitTopLevel(v) {
	const out = [];
	let depth = 0, cur = '';
	for (const ch of v) {
		if (ch === '(') depth++;
		else if (ch === ')') depth--;
		if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
	}
	if (cur.trim()) out.push(cur.trim());
	return out;
}

/**
 * A circle disc's paint: `{ cx, cy, r, reach, fill, outer, inset }` (reach is the widest outer
 * ring, in CSS px), `{ why }` for a disc drawn some way this does not model, or null when the box
 * is not a disc at all.
 */
function discOf(cs, rect, color) {
	const { width: w, height: h } = rect;
	if (!w || !h || Math.abs(w - h) > 0.01) return null;
	const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => cs[`border${k}Radius`]);
	if (!radii.every((v) => v === '50%' || px(v) >= w / 2 - 0.01)) return null;
	if (cs.backgroundImage !== 'none') return { why: 'image' };
	if (['Top', 'Right', 'Bottom', 'Left'].some((k) => px(cs[`border${k}Width`]) > 0 && cs[`border${k}Style`] !== 'none')) return { why: 'border' };
	if (cs.outlineStyle !== 'none' && px(cs.outlineWidth) > 0) return { why: 'outline' };
	const outer = [], inset = [];
	if (cs.boxShadow !== 'none') {
		for (const s of splitTopLevel(cs.boxShadow)) {
			const tokens = [];
			let depth = 0, cur = '';
			for (const ch of `${s} `) {
				if (ch === '(') depth++;
				else if (ch === ')') depth--;
				if (ch === ' ' && !depth) { if (cur) tokens.push(cur); cur = ''; } else cur += ch;
			}
			const lens = tokens.filter((t) => /^-?[\d.]+(px)?$/.test(t)).map(parseFloat);
			const isInset = tokens.includes('inset');
			const c = tokens.find((t) => t !== 'inset' && !/^-?[\d.]+(px)?$/.test(t));
			if (lens[0] || lens[1] || lens[2]) return { why: 'shadow' };
			const spread = lens[3] || 0;
			if (spread < 0) return { why: 'shadow' };
			const ink = color(c);
			if (!spread || !ink) continue;
			(isInset ? inset : outer).push({ w: spread, c: ink });
		}
	}
	return { cx: rect.left + w / 2, cy: rect.top + h / 2, r: w / 2, reach: Math.max(0, ...outer.map((s) => s.w)),
		fill: color(cs.backgroundColor), outer, inset };
}

/**
 * A `--mark-*` mask as one drawable path: `{ d, mat, box, fill, stroke, sw, cap, join }`, with `d`
 * in the SVG's own units and `mat` placing them on the screen. Null for any mask this cannot draw
 * exactly; the check then stays in the photo. The placement rules are calco's (`markOf`): the
 * mask is centered, unrepeated, and sized to its box, `contain`, `auto` or a share of the box.
 */
function markOf(ps, r, color, doc) {
	const mask = ps.maskImage && ps.maskImage !== 'none' ? ps.maskImage : ps.webkitMaskImage;
	const ink = color(ps.backgroundColor);
	if (!mask || !ink || (ps.backgroundImage && ps.backgroundImage !== 'none')) return null;
	const lead = leadingUrl(mask);
	if (!lead || mask.slice(lead.to).trim()) return null;
	const m = /^data:image\/svg\+xml((?:;[^;,]+)*),([\s\S]*)$/.exec(lead.value);
	if (!m) return null;
	let svg;
	try { svg = /;base64/.test(m[1]) ? atob(m[2]) : decodeURIComponent(m[2]); } catch { return null; }
	const parsed = new doc.defaultView.DOMParser().parseFromString(svg, 'image/svg+xml');
	const root = parsed.documentElement;
	if (root.localName !== 'svg' || parsed.querySelector('parsererror')) return null;
	const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
	if (vb.length !== 4 || vb.some(Number.isNaN) || !(vb[2] > 0 && vb[3] > 0)) return null;
	const paths = [...parsed.querySelectorAll('path')];
	if (!paths.length || parsed.querySelectorAll('*').length !== paths.length + 1) return null;
	if ((ps.maskRepeat || ps.webkitMaskRepeat || 'no-repeat').split(/\s+/).some((v) => v !== 'no-repeat')) return null;
	if (!/^50%\s+50%$/.test((ps.maskPosition || ps.webkitMaskPosition || '50% 50%').trim())) return null;
	const size = (ps.maskSize || ps.webkitMaskSize || 'auto').trim();
	let sx = r.w / vb[2], sy = r.h / vb[3];
	const pct = size.match(/^(\d+(?:\.\d+)?)%(?:\s+(\d+(?:\.\d+)?)%)?$/);
	if (size === 'contain' || size === 'auto' || size === 'auto auto') {
		sx = sy = size === 'contain' ? Math.min(sx, sy) : 1;
	} else if (pct && !(pct[1] === '100' && (pct[2] ?? '100') === '100')) {
		sx = sy = Math.min((r.w * Number(pct[1])) / 100 / vb[2], (r.h * Number(pct[2] ?? pct[1])) / 100 / vb[3]);
	} else if (!/^100%\s+100%$/.test(size)) return null;
	const attr = (e, k) => e.getAttribute(k) ?? root.getAttribute(k);
	const first = paths[0];
	const keys = ['stroke', 'fill', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'stroke-opacity', 'fill-opacity', 'fill-rule'];
	for (const p of paths) {
		if (p.hasAttribute('transform') || keys.some((k) => attr(p, k) !== attr(first, k))) return null;
	}
	// Opacity in the mask is coverage this does not model.
	if (['opacity', 'stroke-opacity', 'fill-opacity', 'fill-rule'].some((k) => attr(first, k) != null)) return null;
	const stroke = attr(first, 'stroke'), fillAttr = attr(first, 'fill');
	const stroked = !!stroke && stroke !== 'none';
	const filled = fillAttr !== 'none' && (fillAttr !== null || !stroked);
	const sw = stroked ? parseFloat(attr(first, 'stroke-width') ?? '1') : 0;
	if (stroked && !(sw > 0)) return null;
	const d = paths.map((p) => p.getAttribute('d') || '').join(' ');
	if (!d.trim()) return null;
	const mat = [sx, 0, 0, sy, r.x + (r.w - vb[2] * sx) / 2 - vb[0] * sx, r.y + (r.h - vb[3] * sy) / 2 - vb[1] * sy];
	return { d, mat, box: r, fill: filled ? ink : null, stroke: stroked ? ink : null, sw,
		cap: attr(first, 'stroke-linecap') || 'butt', join: attr(first, 'stroke-linejoin') || 'miter' };
}

/** Why an element's border cannot be drawn exactly as vectors ('' when it can). */
function borderRefusal(el, cs, sides, section) {
	if (!ancestry(el, section).plain) return 'transform';
	if (cs.filter !== 'none' || cs.backdropFilter !== 'none') return 'filter';
	if (cs.mixBlendMode !== 'normal') return 'blend-mode';
	if ((cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none')) return 'mask';
	if (cs.clipPath !== 'none') return 'clip-path';
	if (cs.borderImageSource && cs.borderImageSource !== 'none') return 'image';
	// A ::before/::after with a border may inherit this element's border color, and a pseudo-
	// element cannot be given an inline style to keep it when the border goes transparent.
	for (const pseudo of ['::before', '::after']) {
		const ps = gcs(el, pseudo);
		if (ps.content && ps.content !== 'none' && ps.content !== 'normal' && ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(ps[`border${k}Width`]) > 0)) return 'pseudo';
	}
	// An outline paints over the border band (a negative offset, or a wide one) and is not drawn.
	if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) return 'outline';
	// Collapsed table borders are shared between cells: each cell's box reaches only the middle
	// of the line, so drawing each cell's width inward doubles every inner edge.
	const table = el.closest('table');
	if (table && gcs(table).borderCollapse === 'collapse') return 'collapsed-table';
	const on = sides.filter((s) => s.on);
	if (on.some((s) => s.style !== 'solid')) return 'style'; // dashed, dotted, double, groove…: the photo's job
	// One color: where two colors meet CSS mitres the corner diagonally.
	if (on.some((s) => s.c.join() !== on[0].c.join())) return 'mixed-color';
	const radius = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => cs[`border${k}Radius`]);
	if (radius.some((v) => v.includes('%') || /\s/.test(v.trim()))) return 'radius'; // elliptical or relative
	if (radius.some((v) => parseFloat(v) > 0) && (on.length !== 4 || on.some((s) => s.w !== on[0].w))) return 'radius';
	return '';
}

/**
 * Does anything paint over this element's border? Sampled at three points down the middle
 * of each drawn side: an image, a box, a pseudo-element or undrawn text there would be buried
 * under a vector border drawn over the photo.
 */
function borderCovered(el, r, sides, scale, doc) {
	const [t, rt, b, l] = sides.map((s) => (s.on ? s.w * scale : 0));
	// The drawn sides' bands. A positioned pseudo-element is over the border only where it reaches
	// one: a checklist row's check, drawn by its ::after at the row's far left, kept every pill on
	// the row (and the row's own rule) in the photo.
	const bands = [t && [r.left, r.top, r.right, r.top + t], b && [r.left, r.bottom - b, r.right, r.bottom],
		l && [r.left, r.top, r.left + l, r.bottom], rt && [r.right - rt, r.top, r.right, r.bottom]].filter(Boolean);
	const reaches = (host, ps) => {
		if (ps.position !== 'absolute') return true; // placed some way pseudoRect does not model
		// Ink past its own box (a shadow, an outline), a margin, or a scale pseudoRect does not model.
		if (ps.boxShadow !== 'none' || (ps.outlineStyle !== 'none' && px(ps.outlineWidth) > 0)) return true;
		if (['Top', 'Right', 'Bottom', 'Left'].some((k) => px(ps[`margin${k}`]))) return true;
		const sec = host.closest('section[data-feybon-slide]');
		if (!sec || Math.abs(ancestry(host, sec).scale - 1) > 1e-6) return true;
		const tr = pseudoTranslation(ps);
		if (!tr) return true;
		const q = pseudoRect(host, ps);
		const [x0, y0, x1, y1] = [q.left + tr[0], q.top + tr[1], q.right + tr[0], q.bottom + tr[1]];
		return bands.some(([bx0, by0, bx1, by1]) => x0 < bx1 && x1 > bx0 && y0 < by1 && y1 > by0);
	};
	for (const pseudo of ['::before', '::after']) {
		const ps = gcs(el, pseudo);
		if (ps.content && ps.content !== 'none' && ps.content !== 'normal' && ps.position !== 'static' && paintsBox(ps) && reaches(el, ps)) return true;
	}
	for (let a = el.parentElement; a && a !== doc.body; a = a.parentElement) {
		for (const pseudo of ['::after', '::before']) {
			const ps = gcs(a, pseudo);
			if (!ps.content || ps.content === 'none' || ps.content === 'normal') continue;
			if (pseudo === '::before' && ps.position === 'static') continue;
			if (paintsBox(ps) && reaches(a, ps)) return true;
		}
		if (a.matches('section[data-feybon-slide]')) break;
	}
	// A picture's callout overlay (`.picture-callouts-art`, Cartiglio's SVG) paints over a gallery's mat, the panel's
	// border: the overlay is positioned at the content plane and comes after the panel. The writer draws HTML borders after
	// every SVG shape, and a hit test cannot see the overlay (`pointer-events: none`), so a mat drawn as a vector buried
	// the leaders that cross it. Scoped to that overlay alone: any other SVG keeps the hit test's answer, whatever its
	// stacking. A mat one of the overlay's shapes reaches stays in the photo, under them.
	const section = el.closest('section');
	const art = section ? section.querySelectorAll(':scope > .picture-callouts-art svg') : [];
	for (const svg of art) {
		if (el.contains(svg) || !(el.compareDocumentPosition(svg) & 4)) continue;
		for (const shape of svg.querySelectorAll(SVG_SHAPES)) {
			const q = shape.getBoundingClientRect();
			if (!q.width && !q.height) continue;
			if (bands.some(([bx0, by0, bx1, by1]) => q.left <= bx1 && q.right >= bx0 && q.top <= by1 && q.bottom >= by0)) return true;
		}
	}
	const pts = [];
	for (const f of [0.25, 0.5, 0.75]) {
		if (t) pts.push([r.left + f * r.width, r.top + t / 2]);
		if (b) pts.push([r.left + f * r.width, r.bottom - b / 2]);
		if (l) pts.push([r.left + l / 2, r.top + f * r.height]);
		if (rt) pts.push([r.right - rt / 2, r.top + f * r.height]);
	}
	for (const [x, y] of pts) {
		for (const hit of doc.elementsFromPoint(x, y)) {
			// The element, or an ancestor: a point on a rounded side falls outside the element's
			// shape (a pill's capsule end), onto the box that holds it, which paints beneath it.
			// Read as a cover, that kept every pill's outline in the photo (chipOf already knew).
			if (hit === el || hit.contains(el)) break; // everything after this is beneath the border
			if (paints(hit)) return true;
			if ([...hit.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return true; // text over the line
		}
	}
	return false;
}

/**
 * What paints OVER things on this slide, for the SVG and text checks:
 * - `covers(rect, svg)`: does anything outside `svg` paint over `rect`? A 4x4 hit-test grid,
 *   PLUS the centre of every overlap with a positioned box that paints (a badge smaller than a
 *   grid cell slipped between the samples), PLUS any ancestor pseudo-element overlay.
 * - `pseudoOver(el, rect)`: does an ancestor's absolutely positioned ::after (or ::before)
 *   that paints overlap `rect`? A hit test returns the pseudo-element's HOST, which is an
 *   ancestor, so neither check ever saw a scrim or redaction bar drawn this way.
 *   A pseudo that is provably stacked BELOW the text is not over it: the host is its own
 *   stacking context, and the child on the text's path takes a `z-index` (it is positioned, or
 *   a flex or grid item) above the pseudo's. A split panel's clear layer is drawn that way —
 *   band 0 under the panel's text at band 1 — and was refused as a cover, which took every word
 *   on the panel out of the vector text layer and into the photo. Anything short of that proof
 *   keeps the conservative answer.
 */
function makeOverlayModel(section, doc, drawnOver = new Set()) {
	const inter = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
	const hits = (a, b) => { const i = inter(a, b); return i.right > i.left && i.bottom > i.top; };
	let positioned = null;
	const boxes = () => positioned || (positioned = [...section.querySelectorAll('*')].filter((e) => {
		if (e.closest('svg')) return false;
		const cs = gcs(e);
		return !drawnOver.has(e) && cs.position !== 'static' && cs.display !== 'none' && (paints(e) || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
	}).map((e) => ({ e, r: e.getBoundingClientRect() })));
	const pseudoCache = new Map();
	const pseudoRects = (a) => {
		if (pseudoCache.has(a)) return pseudoCache.get(a);
		const out = [];
		for (const pseudo of ['::before', '::after']) {
			const ps = gcs(a, pseudo);
			if (!ps.content || ps.content === 'none' || ps.content === 'normal') continue;
			if (ps.position !== 'absolute' && ps.position !== 'fixed') continue; // in flow: beside, not over
			// It must paint a FILL. A frame drawn only as a border or inset shadow (state-chart's
			// node ring, inset 2.7px over the whole card) paints its edges, not the text inside.
			if (!paintsFill(ps)) continue;
			out.push({ r: pseudoRect(a, ps), z: ps.zIndex });
		}
		pseudoCache.set(a, out);
		return out;
	};
	// Is the host's pseudo (at `pz`) stacked below `child`, the host's child on the text's path?
	const stackedBelow = (host, pz, child) => {
		if (pz === 'auto' || child === host) return false;
		const hs = gcs(host);
		if (hs.isolation !== 'isolate' && hs.zIndex === 'auto') return false; // not its own stacking context
		const cs = gcs(child);
		// A `display: contents` child makes no box, so its z-index does nothing and its own
		// children paint at `auto`, under the pseudo (found by the #2457 checker).
		if (cs.display === 'contents' || cs.display === 'none') return false;
		const takesZ = cs.position !== 'static' || /^(inline-)?(flex|grid)$/.test(hs.display);
		return takesZ && cs.zIndex !== 'auto' && Number(cs.zIndex) > Number(pz);
	};
	const pseudoOver = (el, rect) => {
		for (let c = el, a = el.parentElement; a && a !== section; c = a, a = a.parentElement) {
			if (pseudoRects(a).some((q) => hits(q.r, rect) && !stackedBelow(a, q.z, c))) return true;
		}
		return false;
	};
	const sample = (x, y, svg) => {
		for (const hit of doc.elementsFromPoint(x, y)) {
			if (hit === svg || svg.contains(hit) || hit.contains(svg)) return false;
			// Drawn as a vector above the SVG (a spark's end dot): it leaves the photo, so it buries nothing.
			if (drawnOver.has(hit)) continue;
			if (paints(hit) || [...hit.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return true;
		}
		return false;
	};
	const covers = (r, svg) => hitTestable(svg, doc, () => coversAt(r, svg));
	const coversAt = (r, svg) => {
		if (!r.width && !r.height) return false;
		if (pseudoOver(svg, r)) return true;
		for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (sample(r.left + ((i + 0.5) / 4) * r.width, r.top + ((j + 0.5) / 4) * r.height, svg)) return true;
		for (const { e, r: b } of boxes()) {
			if (e.contains(svg) || svg.contains(e) || !hits(b, r)) continue;
			const i = inter(b, r);
			if (sample((i.left + i.right) / 2, (i.top + i.bottom) / 2, svg)) return true;
		}
		return false;
	};
	return { covers, pseudoOver };
}

/**
 * The middle half of a word's line box: where its glyphs are. A line box reaches past its
 * ink (leading), and a connector hung just below a card overlapped the label's box without
 * touching a glyph (authority-chain: six labels wrongly left in the photo). A bar that hides
 * text covers its middle.
 */
const inkBand = (x, y, w, h) => ({ left: x, right: x + w, top: y + h * 0.25, bottom: y + h * 0.75 });

/** The screen rect of an absolutely positioned pseudo-element of `host`. */
function pseudoRect(host, ps) {
	// Its containing block: the nearest positioned (or transformed) box, from the host up.
	let cb = host;
	while (cb.parentElement && gcs(cb).position === 'static' && !establishesFixedCb(gcs(cb))) cb = cb.parentElement;
	const cs = gcs(cb), r = cb.getBoundingClientRect();
	const pb = { left: r.left + px(cs.borderLeftWidth), top: r.top + px(cs.borderTopWidth), right: r.right - px(cs.borderRightWidth), bottom: r.bottom - px(cs.borderBottomWidth) };
	const num = (v) => (v === 'auto' || v === '' ? null : parseFloat(v));
	const [L, R, T, B, W, H] = [ps.left, ps.right, ps.top, ps.bottom, ps.width, ps.height].map(num);
	// Unknown geometry: assume it spans its containing block (refusing is the safe side).
	const x0 = L != null ? pb.left + L : R != null && W != null ? pb.right - R - W : pb.left;
	const x1 = W != null ? x0 + W : R != null ? pb.right - R : pb.right;
	const y0 = T != null ? pb.top + T : B != null && H != null ? pb.bottom - B - H : pb.top;
	const y1 = H != null ? y0 + H : B != null ? pb.bottom - B : pb.bottom;
	return { left: x0, top: y0, right: x1, bottom: y1 };
}

/** Does any element paint on top of this image? Sampled on a 5x5 grid of its visible box. */
function paintedAbove(el, isImg, place, doc) {
	return hitTestable(el, doc, () => paintedAboveAt(el, isImg, place, doc));
}

function paintedAboveAt(el, isImg, place, doc) {
	const r = el.getBoundingClientRect();
	const x0 = Math.max(r.left, place.x), y0 = Math.max(r.top, place.y);
	const x1 = Math.min(r.right, place.x + place.w), y1 = Math.min(r.bottom, place.y + place.h);
	if (x1 <= x0 || y1 <= y0) return false;
	// The media plugins' tone and finish layers (lib/base/base.media.css), and a background panel's OWN ::after (a `bleed`
	// slide's scrim), paint over the picture but take no hit test (`pointer-events: none`), so the grid below never finds them.
	// A picture under them stays in the photo, where the layers are: drawn as a vector on top, it hid its own duotone.
	const host = isImg ? el.parentElement : el;
	if (host?.querySelector?.(':scope > :is(.fey-media-tone, .fey-media-finish)')) return true;
	// A callout spotlight's dim (lib/transformers/picture-callouts-place.js) is the same kind of layer: the drawing sits in
	// the picture's section, over it, with `pointer-events: none`, so the grid below never finds it. Drawn as a separate
	// image on top, the picture hid the dim in the photo under it: a spotlight dimmed nothing over the picture in a PDF.
	// Only the picture the callouts sit on (its panel, or an image inside it); another raster on the slide keeps its own
	// pixels. The photo it joins is capped (compose.mjs), so a spotlit screenshot draws a little softer than an unlit one.
	if (el.closest('.feybon-bg') && el.closest('section')?.querySelector(':scope > .picture-callouts-art .cartiglio-dim')) return true;
	if (!isImg) {
		for (const pseudo of ['::after', '::before']) {
			const ps = gcs(el, pseudo);
			if (ps.content && ps.content !== 'none' && ps.content !== 'normal' && ps.position !== 'static' && paintsBox(ps)) return true;
		}
	}
	// An ancestor's ::after (and a positioned ::before) paints over its descendants — a
	// scrim over a hero image is exactly that — and no hit test returns a pseudo-element.
	for (let a = el.parentElement; a && a !== doc.body; a = a.parentElement) {
		for (const pseudo of ['::after', '::before']) {
			const ps = gcs(a, pseudo);
			if (!ps.content || ps.content === 'none' || ps.content === 'normal') continue;
			if (pseudo === '::before' && ps.position === 'static') continue;
			if (paintsBox(ps)) return true;
		}
		if (a.matches('section[data-feybon-slide]')) break;
	}
	const seen = new Set();
	for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
		const px0 = x0 + ((i + 0.5) / 5) * (x1 - x0), py0 = y0 + ((j + 0.5) / 5) * (y1 - y0);
		for (const hit of doc.elementsFromPoint(px0, py0)) {
			if (hit === el) break; // everything after this is beneath it
			if (seen.has(hit)) continue;
			seen.add(hit);
			if (!isImg && el.contains(hit) && !paints(hit)) continue;
			if (paints(hit)) return true;
		}
	}
	return false;
}

/** Does anything that paints sit above `el`'s text at (x, y)? */
function textCovered(el, x, y, doc) {
	return hitTestable(el, doc, () => textCoveredAt(el, x, y, doc));
}

/**
 * Run `fn` with `el` visible to hit tests. A hit test skips `pointer-events: none`, so an element
 * that opts out of clicks (the page number, lib/forms/tile/pagination; an author's
 * `<img style="pointer-events:none">`) never finds its own box and reads as covered by whatever
 * lies under it. Let the test see it for this one call, then put the author's value back.
 * Still blind: a `pointer-events: none` image or SVG that paints ABOVE the subject takes no hit
 * test and paints no box, so readSlide's own force skips it and it is not seen as a cover (the
 * checker's pass, 2026-12-04; it was already so for a subject that takes clicks).
 */
function hitTestable(el, doc, fn) {
	const release = forceHittable(el, doc);
	try {
		return fn();
	} finally {
		release();
	}
}

/** Make `el` visible to hit tests; returns the call that puts the author's value back. */
function forceHittable(el, doc) {
	const view = doc.defaultView;
	if (!view || view.getComputedStyle(el).pointerEvents !== 'none') return () => {};
	const prior = el.style.getPropertyValue('pointer-events');
	const priority = el.style.getPropertyPriority('pointer-events');
	el.style.setProperty('pointer-events', 'auto', 'important');
	return () => {
		if (prior) el.style.setProperty('pointer-events', prior, priority);
		else el.style.removeProperty('pointer-events');
	};
}

function textCoveredAt(el, x, y, doc) {
	for (const hit of doc.elementsFromPoint(x, y)) {
		if (hit === el || hit.contains(el)) return false; // reached the text's own box: nothing above
		if (el.contains(hit)) continue; // an inline child of the text's own element
		// An <svg>'s box is not its ink, and its shapes are drawn as vectors: KaTeX's root sign
		// is an SVG whose box spans the formula under it, which it does not cover.
		if (hit.tagName.toLowerCase() === 'svg') continue;
		if (paints(hit)) return true;
	}
	return false;
}

/** Whether a computed style paints across its box (not only at its edges): a fill or an image. */
function paintsFill(cs) {
	if (cs.visibility !== 'visible' || Number(cs.opacity) === 0) return false;
	const bg = cs.backgroundColor;
	return (bg && !/rgba\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(bg)) || cs.backgroundImage !== 'none' || (cs.backdropFilter && cs.backdropFilter !== 'none');
}

/** Whether a computed style paints a box of its own: a fill, an image, a border, a shadow. */
function paintsBox(cs) {
	if (cs.visibility !== 'visible' || Number(cs.opacity) === 0) return false;
	const bg = cs.backgroundColor;
	if (bg && !/rgba\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(bg)) return true;
	if (cs.backgroundImage !== 'none') return true;
	if (cs.boxShadow !== 'none' || cs.backdropFilter !== 'none') return true;
	for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none') return true;
	return parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none';
}

/**
 * Whether an element puts anything into the PHOTO above an image: its own box, a pseudo-
 * element, or text the writer will not draw (a text shadow, a transform) — which stays in
 * the photo, and a native image drawn over the photo would bury it.
 */
function paints(el) {
	if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') return false; // SVG geometry is drawn as vectors
	const cs = gcs(el);
	if (paintsBox(cs)) return true;
	for (const pseudo of ['::before', '::after']) {
		const ps = gcs(el, pseudo);
		if (ps.content && ps.content !== 'none' && ps.content !== 'normal' && (paintsBox(ps) || !/^["']{2}$/.test(ps.content))) return true;
	}
	const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
	if (ownText && (textRefusal(cs, el) || !ancestry(el, el.closest('section') || el.ownerDocument.body).plain)) return true;
	return el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS' || el.tagName.toLowerCase() === 'svg';
}

const urlOf = (v) => cssUrls(v)[0]?.value || '';
const px = (v) => parseFloat(v) || 0;

/** Where an <img> draws: its content box, then object-fit / object-position. */
function imgPlacement(el, cs) {
	const r = el.getBoundingClientRect();
	const bx = r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft), by = r.top + px(cs.borderTopWidth) + px(cs.paddingTop);
	const bw = r.width - px(cs.borderLeftWidth) - px(cs.borderRightWidth) - px(cs.paddingLeft) - px(cs.paddingRight);
	const bh = r.height - px(cs.borderTopWidth) - px(cs.borderBottomWidth) - px(cs.paddingTop) - px(cs.paddingBottom);
	const nw = el.naturalWidth, nh = el.naturalHeight;
	if (!(bw > 0 && bh > 0 && nw && nh)) return null;
	let w = bw, h = bh;
	const fit = cs.objectFit;
	if (fit === 'contain' || fit === 'cover' || fit === 'scale-down' || fit === 'none') {
		const k = fit === 'none' ? 1 : fit === 'cover' ? Math.max(bw / nw, bh / nh) : Math.min(bw / nw, bh / nh);
		const kk = fit === 'scale-down' ? Math.min(1, k) : k;
		w = nw * kk; h = nh * kk;
	}
	const [px0, py0] = positionIn(cs.objectPosition, bw - w, bh - h);
	return { url: el.currentSrc || el.src, x: bx + px0, y: by + py0, w, h };
}

/** Where a single-layer, non-repeating CSS background image draws (origin: padding box). */
function bgPlacement(el, cs) {
	const url = urlOf(cs.backgroundImage);
	if (!url) return null;
	const r = el.getBoundingClientRect();
	const origin = cs.backgroundOrigin;
	const inset = (side) => (origin === 'border-box' ? 0 : px(cs[`border${side}Width`]) + (origin === 'content-box' ? px(cs[`padding${side}`]) : 0));
	const ax = r.left + inset('Left'), ay = r.top + inset('Top');
	const aw = r.width - inset('Left') - inset('Right'), ah = r.height - inset('Top') - inset('Bottom');
	const nat = naturalSizeOf(url, el.ownerDocument);
	if (!nat || !(aw > 0 && ah > 0)) return null;
	let w, h;
	const size = cs.backgroundSize.trim();
	if (size === 'cover' || size === 'contain') {
		const k = size === 'cover' ? Math.max(aw / nat.w, ah / nat.h) : Math.min(aw / nat.w, ah / nat.h);
		w = nat.w * k; h = nat.h * k;
	} else {
		const [sw, sh = 'auto'] = size.split(/\s+/);
		const len = (v, of) => (v.endsWith('%') ? (parseFloat(v) / 100) * of : parseFloat(v));
		w = sw === 'auto' ? null : len(sw, aw);
		h = sh === 'auto' ? null : len(sh, ah);
		if (w == null && h == null) { w = nat.w; h = nat.h; } else if (w == null) w = (h * nat.w) / nat.h; else if (h == null) h = (w * nat.h) / nat.w;
	}
	const [px0, py0] = positionIn(`${cs.backgroundPositionX} ${cs.backgroundPositionY}`, aw - w, ah - h);
	return { url, x: ax + px0, y: ay + py0, w, h };
}

/** A computed position pair ("50% 0px", "right 10px bottom 0") inside `free` px of slack. */
function positionIn(v, freeX, freeY) {
	const parts = v.trim().split(/\s+/);
	const one = (tok, free) => {
		if (!tok) return free / 2;
		if (tok.endsWith('%')) return (parseFloat(tok) / 100) * free;
		if (tok.includes('calc')) return free / 2;
		return parseFloat(tok) || 0;
	};
	if (parts.length === 2) return [one(parts[0], freeX), one(parts[1], freeY)];
	return [one(parts[0], freeX), one(parts[1] || '50%', freeY)];
}

const naturalCache = new Map();
/** A background image's natural size, from the browser's own decoded copy. */
function naturalSizeOf(url, doc) {
	if (naturalCache.has(url)) return naturalCache.get(url);
	const im = new doc.defaultView.Image();
	im.src = url;
	const out = im.complete && im.naturalWidth ? { w: im.naturalWidth, h: im.naturalHeight } : null;
	if (out) naturalCache.set(url, out); // a miss is not cached: the image may still be loading
	return out;
}

/** The element's own rounded border-box as a clip, when it is rounded. */
function roundedClip(el, cs, ox, oy) {
	const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => px(cs[`border${k}Radius`]));
	if (!radii.some(Boolean)) return null;
	const r = el.getBoundingClientRect();
	return [{ d: roundedRectPath(r.left - ox, r.top - oy, r.width, r.height, radii), mat: [1, 0, 0, 1, 0, 0] }];
}

/** Every overflow-clipping ancestor between `el` and the slide, as rectangle clips. */
function htmlClips(el, section, ox, oy) {
	const out = [];
	// Follow the CONTAINING-BLOCK chain, not the DOM chain: an absolutely positioned box
	// escapes every overflow clip between it and its positioned ancestor (and a fixed one,
	// every clip below a transformed ancestor). Clipping it to those drew it away entirely.
	const escapes = (pos, cs) => (pos === 'absolute' ? cs.position === 'static' && !establishesFixedCb(cs)
		: pos === 'fixed' ? !establishesFixedCb(cs) : false);
	let pos = gcs(el).position;
	for (let e = el.parentElement; e && e !== section; e = e.parentElement) {
		const cs = gcs(e);
		if (escapes(pos, cs)) continue;
		pos = cs.position;
		// Each axis clips on its own (`overflow-x: clip` leaves y alone); `contain: paint` and
		// `clip` clip both.
		const all = cs.clip !== 'auto' || /paint|strict|content/.test(cs.contain || '');
		const cx = all || cs.overflowX !== 'visible', cy = all || cs.overflowY !== 'visible';
		if (!cx && !cy) continue;
		// Overflow clips at the PADDING box: inside the border, with the radii shrunk to match.
		const r = e.getBoundingClientRect();
		const [bt, br, bb, bl] = ['Top', 'Right', 'Bottom', 'Left'].map((k) => px(cs[`border${k}Width`]));
		const BIG = 1e5;
		const x = cx ? r.left + bl - ox : -BIG, w = cx ? r.width - bl - br : 2 * BIG;
		const y = cy ? r.top + bt - oy : -BIG, h = cy ? r.height - bt - bb : 2 * BIG;
		const radii = cx && cy ? ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k, i) => Math.max(0, px(cs[`border${k}Radius`]) - [Math.max(bt, bl), Math.max(bt, br), Math.max(bb, br), Math.max(bb, bl)][i])) : [0, 0, 0, 0];
		out.push([{ d: roundedRectPath(x, y, w, h, radii), mat: [1, 0, 0, 1, 0, 0] }]);
	}
	return out;
}

/** Whether a box is the containing block for fixed (and absolute) descendants besides position. */
const establishesFixedCb = (cs) => cs.transform !== 'none' || cs.filter !== 'none' || cs.perspective !== 'none'
	|| /paint|layout|strict|content/.test(cs.contain || '') || /transform|filter|perspective/.test(cs.willChange || '');

function roundedRectPath(x, y, w, h, [tl, tr, br, bl]) {
	const k = Math.min(1, w / Math.max(1e-6, tl + tr), w / Math.max(1e-6, bl + br), h / Math.max(1e-6, tl + bl), h / Math.max(1e-6, tr + br));
	[tl, tr, br, bl] = [tl * k, tr * k, br * k, bl * k];
	return `M${x + tl} ${y}H${x + w - tr}${tr ? `A${tr} ${tr} 0 0 1 ${x + w} ${y + tr}` : ''}V${y + h - br}${br ? `A${br} ${br} 0 0 1 ${x + w - br} ${y + h}` : ''}H${x + bl}${bl ? `A${bl} ${bl} 0 0 1 ${x} ${y + h - bl}` : ''}V${y + tl}${tl ? `A${tl} ${tl} 0 0 1 ${x + tl} ${y}` : ''}Z`;
}

/** An SVG geometry element as path data in its own user space. */
function shapePath(el) {
	const tag = el.tagName.toLowerCase();
	const g = (a) => (el[a]?.baseVal && 'value' in el[a].baseVal ? el[a].baseVal.value : Number(el.getAttribute(a) || 0));
	if (tag === 'path') return el.getAttribute('d') || '';
	if (tag === 'line') return `M${g('x1')} ${g('y1')}L${g('x2')} ${g('y2')}`;
	if (tag === 'rect') {
		const x = g('x'), y = g('y'), w = g('width'), h = g('height');
		if (!w || !h) return '';
		let rx = g('rx'), ry = g('ry');
		if (!el.hasAttribute('rx') && el.hasAttribute('ry')) rx = ry;
		if (!el.hasAttribute('ry') && el.hasAttribute('rx')) ry = rx;
		const cs = gcs(el);
		if (!rx && cs.rx !== 'auto') rx = parseFloat(cs.rx) || 0;
		if (!ry && cs.ry !== 'auto') ry = parseFloat(cs.ry) || rx;
		rx = Math.min(rx, w / 2); ry = Math.min(ry || rx, h / 2);
		if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
		return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
	}
	if (tag === 'circle' || tag === 'ellipse') {
		const cx = g('cx'), cy = g('cy');
		const rx = tag === 'circle' ? g('r') : g('rx'), ry = tag === 'circle' ? g('r') : g('ry');
		if (!rx || !ry) return '';
		return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
	}
	const pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
	let d = '';
	for (let i = 0; i + 1 < pts.length; i += 2) d += `${i ? 'L' : 'M'}${pts[i]} ${pts[i + 1]}`;
	return d && tag === 'polygon' ? `${d}Z` : d;
}

/** Stylesheets whose rules the page cannot read (cross-origin): the host may supply them. */
export function blockedSheetHrefs(doc) {
	const out = [];
	for (const sheet of doc.styleSheets) {
		try { void sheet.cssRules; } catch { if (sheet.href) out.push(sheet.href); }
	}
	return out;
}

/** The deck's @font-face rules: family, weight (or range), style, and source URL. */
export function readFontFaces(doc, blockedSheets = {}) {
	const out = [];
	for (const sheet of doc.styleSheets) {
		let rules;
		try {
			rules = sheet.cssRules;
		} catch {
			// A cross-origin sheet (a file:// stylesheet in the CLI's file:// page) hides its
			// rules; the host may hand over its @font-face rules as text.
			const text = blockedSheets[sheet.href];
			if (!text) continue;
			const parsed = new doc.defaultView.CSSStyleSheet();
			try { parsed.replaceSync(text); } catch { continue; }
			rules = parsed.cssRules;
		}
		const base = sheet.href;
		for (const r of rules) {
			if (r.type !== 5) continue; // CSSRule.FONT_FACE_RULE
			const src = r.style.getPropertyValue('src');
			const raw = cssUrls(src)[0]?.value;
			if (!raw) continue;
			// Relative to the STYLESHEET that declares it (KaTeX's fonts sit beside katex.css).
			let url = raw;
			try { url = new URL(raw, base || doc.baseURI).href; } catch {}
			out.push({
				fam: r.style.getPropertyValue('font-family').replace(/["']/g, '').trim(),
				wt: (r.style.getPropertyValue('font-weight') || '400').replace('normal', '400').replace('bold', '700'),
				st: r.style.getPropertyValue('font-style') || 'normal',
				url,
			});
		}
	}
	return out;
}

/**
 * Hide what the PDF will draw, so the photo carries only the rest; returns `restore`.
 * Text is hidden by fill color (layout never moves); SVG shapes are removed from
 * rendering, because not every camera honors `visibility` on a cloned SVG.
 * Pseudo-element text (page numbers, bullets) is never drawn yet, so it is kept visible: a
 * `::before`/`::after` by a stylesheet rule, a list marker by hiding its item's text, not the item.
 */
export function hideDrawn(doc, slides) {
	const undo = [];
	// Which elements had no `style` attribute at all (restore takes the emptied attribute back off).
	const bare = new Set();
	const set = (el, prop, val) => {
		if (!el.hasAttribute('style')) bare.add(el);
		undo.push([el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
		el.style.setProperty(prop, val, 'important');
	};
	const textEls = new Set(), shapeEls = new Set();
	for (const s of slides) {
		for (const w of s.words) if (!w.svg) textEls.add(w.el); else shapeEls.add(w.el);
		for (const sh of s.shapes) if (!sh.border && !sh.edge && !sh.chip && !sh.check && !sh.tile && !sh.dot && !sh.pseudoMark) shapeEls.add(sh.el);
	}
	// Each list item's marker paint, read BEFORE anything below changes the page: the fill hide turns a
	// marker's fill transparent, so a marker read later has nothing to restore (`markerPass`).
	const markerSnap = snapMarkerItems(textEls);
	// The section's own edge: a border bar drops its image and goes transparent on its side
	// (its width stays, so nothing moves); a gradient background layer drops its image and
	// leaves the slide's color. A child that inherits that side's border color keeps it.
	for (const s of slides) for (const sh of s.shapes) {
		if (!sh.edge) continue;
		if (sh.edge === 'background') { set(sh.el, 'background-image', 'none'); continue; }
		if (sh.edge === 'overlay') { set(sh.el, 'background-image', 'none'); set(sh.el, 'background-color', 'transparent'); continue; }
		const prop = `${sh.edge}-color`;
		for (const c of sh.el.querySelectorAll('*')) {
			if (c.closest('svg')) continue;
			const ccs = gcs(c);
			if (parseFloat(ccs.getPropertyValue(`${sh.edge}-width`)) > 0) set(c, prop, ccs.getPropertyValue(prop));
		}
		set(sh.el, 'border-image-source', 'none');
		set(sh.el, prop, 'transparent');
	}
	// A drawn finish layer leaves the photo with the slide's own color under it: the photo is then a transparent picture of
	// what is left, drawn over the color and the finish layer the writer paints first (`readFinishLayer`).
	for (const s of slides) {
		if (!s.finishLayer) continue;
		for (const h of s.finishLayer.hide) if (h.image) set(h.el, 'background-image', 'none');
		set(s.finishLayer.el.parentElement, 'background-color', 'transparent');
		if (s.finishLayer.sectionImage) set(s.finishLayer.el.parentElement, 'background-image', 'none');
		if (s.finishLayer.rings) set(s.finishLayer.el.parentElement, 'box-shadow', 'none');
	}
	// A drawn border keeps its width (nothing moves) and goes transparent in the photo.
	// A child whose border color INHERITS (or is currentColor of an inherited color) would go
	// transparent with it, so every undrawn bordered descendant keeps the color it had.
	const borderEls = new Set(slides.flatMap((s) => s.shapes.filter((sh) => sh.border).map((sh) => sh.el)));
	const keep = [];
	for (const el of borderEls) for (const c of el.querySelectorAll('*')) {
		if (borderEls.has(c) || c.closest('svg')) continue;
		const cs = gcs(c);
		const sides = ['top', 'right', 'bottom', 'left'].filter((k) => parseFloat(cs.getPropertyValue(`border-${k}-width`)) > 0);
		for (const k of sides) keep.push([c, `border-${k}-color`, cs.getPropertyValue(`border-${k}-color`)]);
	}
	for (const el of borderEls) set(el, 'border-color', 'transparent');
	// A drawn chip's fill leaves the photo the same way: the box keeps its size, only its paint goes.
	// `transition: none` first, or a chip that animates its fill is photographed mid-fade.
	for (const s of slides) for (const sh of s.shapes) if (sh.chip) { set(sh.el, 'transition', 'none'); set(sh.el, 'background-color', 'transparent'); }
	// A drawn check keeps its box too: a disc that is the host's own box goes with its mark
	// (`visibility`, which its ::after inherits); a checklist row's disc is its ::before, so only
	// the row's two pseudo-elements go, through the stylesheet below.
	const checkRows = new Set(), markEls = new Set();
	for (const s of slides) for (const sh of s.shapes) {
		if (sh.check === 'self') set(sh.el, 'visibility', 'hidden');
		else if (sh.check === 'before' && !checkRows.has(sh.el)) { checkRows.add(sh.el); sh.el.setAttribute(DRAWN_CHECK, ''); }
		// An avatar's tile leaves by its fill, like a chip; a spark's dot by its visibility; a masked mark (and an
		// avatar's ring) by its pseudo-element alone, through the stylesheet below.
		if (sh.tile) { set(sh.el, 'transition', 'none'); set(sh.el, 'background-color', 'transparent'); }
		if (sh.dot) set(sh.el, 'visibility', 'hidden');
		if (sh.pseudoMark) {
			const now = (sh.el.getAttribute(DRAWN_MARK) || '').split(' ').filter(Boolean);
			if (!now.includes(sh.pseudoMark)) { sh.el.setAttribute(DRAWN_MARK, [...now, sh.pseudoMark].join(' ')); markEls.add(sh.el); }
		}
	}
	// A drawn finish layer's mark and edge pseudo-elements leave the photo the same way (they hold no text: `readFinishLayer`).
	for (const s of slides) for (const h of s.finishLayer?.hide || []) {
		if (!h.pseudos.length) continue;
		const now = (h.el.getAttribute(DRAWN_MARK) || '').split(' ').filter(Boolean);
		const add = h.pseudos.map((p) => p.slice(2)).filter((p) => !now.includes(p));
		if (add.length) { h.el.setAttribute(DRAWN_MARK, [...now, ...add].join(' ')); markEls.add(h.el); }
	}
	for (const [c, prop, v] of keep) set(c, prop, v);
	// A text decoration (underline, line-through) is not drawn by the writer: it stays in the
	// photo, where the browser already placed it. Its default color is currentcolor, which
	// Blink paints with the TEXT FILL, so hiding the text below erased the line with it: a
	// rejected option's strikethrough went missing from every CLI PDF (gallery p.51). The line
	// is painted by the element that DECLARES it, which may be any ancestor of the drawn text (a
	// decoration propagates to in-flow descendants from as high as <body>), so each declaring
	// element keeps its decoration color pinned to the color the line was painted in: the
	// computed one, or, where that is currentcolor (reported as `color`), the text fill, which
	// is what Blink actually paints it with when an author sets the two apart.
	const decorated = new Set();
	for (const el of textEls) {
		for (let e = el; e && !decorated.has(e); e = e.parentElement) {
			decorated.add(e);
			const cs = gcs(e);
			if (!cs.textDecorationLine || cs.textDecorationLine === 'none') continue;
			const fill = cs.webkitTextFillColor;
			set(e, 'text-decoration-color', fill && cs.textDecorationColor === cs.color ? fill : cs.textDecorationColor);
		}
	}
	const style = doc.createElement('style');
	doc.head.appendChild(style);
	for (const el of textEls) { el.setAttribute(DRAWN_TEXT, ''); set(el, '-webkit-text-fill-color', 'transparent'); }
	for (const el of shapeEls) { el.setAttribute(DRAWN_SHAPE, ''); set(el, 'display', 'none'); }
	// Images: an <img> keeps its box (visibility), a background drops only its image layer. An <img> standing on its own
	// ground (the deck logo's tile) leaves the ground in the photo: only the picture moves out of its content box.
	for (const s of slides) for (const im of s.images || []) {
		if (im.kind !== 'img') set(im.el, 'background-image', 'none');
		else if (im.ground) { set(im.el, 'object-position', '-99999px 0'); set(im.el, 'object-fit', 'none'); }
		else set(im.el, 'visibility', 'hidden');
	}
	// Children that are NOT drawn must keep their own color: re-assert it where inheritance
	// from a hidden parent would otherwise blank them.
	for (const el of textEls) for (const c of el.querySelectorAll('*')) if (!c.hasAttribute(DRAWN_TEXT) && !c.closest('svg')) set(c, '-webkit-text-fill-color', 'currentcolor');
	// A pseudo's text is not drawn, so it stays in the photo; an icon glyph is the exception, drawn as its span's word
	// (`materializeIconGlyphs`), so its `::before` leaves the photo with it.
	style.textContent = `[${DRAWN_TEXT}]::before,[${DRAWN_TEXT}]::after{-webkit-text-fill-color:currentcolor!important}`
		+ `[${DRAWN_TEXT}][data-glyph]::before{-webkit-text-fill-color:transparent!important}`
		+ `[${DRAWN_CHECK}]::before,[${DRAWN_CHECK}]::after{visibility:hidden!important}`
		+ `[${DRAWN_MARK}~="before"]::before,[${DRAWN_MARK}~="after"]::after{visibility:hidden!important}`;
	const { kept: markerEls, refused } = markerPass(textEls, markerSnap, style.sheet, set);
	// The camera copies each <style> element's TEXT into the clone it photographs, and `insertRule` does not change
	// the text: write the sheet back once, or the photo has no marker colors (an invisible marker on every item).
	style.textContent = [...style.sheet.cssRules].map((r) => r.cssText).join('\n');
	const restore = () => {
		style.remove();
		for (const el of markerEls) el.removeAttribute(DRAWN_MARKER);
		for (const [el, prop, v, pr] of undo.reverse()) { if (v) el.style.setProperty(prop, v, pr); else el.style.removeProperty(prop); }
		for (const el of textEls) el.removeAttribute(DRAWN_TEXT);
		for (const el of shapeEls) el.removeAttribute(DRAWN_SHAPE);
		for (const el of checkRows) el.removeAttribute(DRAWN_CHECK);
		for (const el of markEls) el.removeAttribute(DRAWN_MARK);
		for (const el of bare) if (el.getAttribute('style') === '') el.removeAttribute('style');
	};
	// For the report: items that kept their marker, and what made each of the others take the fill hide.
	restore.markers = { tried: markerSnap.size, kept: markerEls.size, refused };
	return restore;
}

/**
 * The paints of a list item's own box that follow `currentcolor` and must survive its `color: transparent`. NOT
 * INHERITED, every one: a pinned inherited color (text-emphasis-color, -webkit-text-stroke-color) would hand each
 * descendant the item's fixed color where it used to resolve currentcolor against its own (the fifth checker).
 * This list is an optimization only: a paint missing from it changes what `markerPass` reads, and the item rolls back.
 */
const ITEM_PAINTS = ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'box-shadow',
	'background-color', 'background-image', 'column-rule-color'];

/**
 * Does this paint of an element draw anything? Only those are pinned, so an unpainted value is never handed to a child's
 * `inherit`. `get` reads a property from a SNAPSHOT (a `fullStyle` map): a CSSStyleDeclaration from getComputedStyle is
 * live, so a "before" read through it answers with the after values (it passed a currentcolor badge as unpainted).
 */
function paintsWith(get, prop) {
	// A `<thing>-color` paints only when its own style and width draw something: borders and their logical aliases
	// (border-block-start-color), outline, column-rule, row-rule and whatever Chromium adds in that shape.
	if (prop.endsWith('-color')) {
		const base = prop.slice(0, -'-color'.length);
		const style = get(`${base}-style`), width = get(`${base}-width`);
		if (style !== undefined && ['none', 'hidden'].includes(style)) return false;
		if (width !== undefined && !(parseFloat(width) > 0)) return false;
	}
	if (prop === 'text-decoration-color') return get('text-decoration-line') !== 'none';
	if (prop === 'text-emphasis-color') return get('text-emphasis-style') !== 'none';
	if (prop === '-webkit-text-stroke-color') return parseFloat(get('-webkit-text-stroke-width')) > 0;
	// Never photographed (the caret, a touch highlight), or applying only to a form control or an SVG element, which an
	// item's own box is not (descendants are compared whole).
	if (['caret-color', '-webkit-tap-highlight-color', 'accent-color', 'fill', 'stroke', 'flood-color', 'lighting-color', 'stop-color'].includes(prop)) return false;
	const v = get(prop);
	return v !== undefined && v !== '' && v !== 'none' && v !== 'rgba(0, 0, 0, 0)' && v !== 'transparent';
}

/**
 * The marker paint of each drawn element that draws a list marker, read before anything is changed (the fill hide turns
 * a marker's fill transparent), plus a cheap pre-filter: an item with something that is known to paint in its color
 * (its own `::first-line` / `::first-letter` color, a border image, a filter, a mask, a reflection, emphasis marks, a
 * text shadow or stroke) is not tried at all. `markerPass` would refuse each of these anyway; this only skips the work.
 */
function snapMarkerItems(textEls) {
	const out = new Map();
	for (const el of textEls) {
		const cs = gcs(el);
		const marker = cs.display.split(/\s+/).includes('list-item') && (cs.listStyleType !== 'none' || cs.listStyleImage !== 'none');
		if (!marker) continue;
		const ms = gcs(el, '::marker');
		const own = (v) => v && v !== 'none';
		const skip = gcs(el, '::first-line').color !== cs.color || gcs(el, '::first-letter').color !== cs.color
			|| own(cs.borderImageSource) || own(cs.filter) || own(cs.backdropFilter) || own(cs.maskImage)
			|| own(cs.webkitMaskImage) || own(cs.webkitMaskBoxImageSource) || own(cs.webkitBoxReflect)
			|| own(cs.textEmphasisStyle) || own(cs.textShadow) || parseFloat(cs.webkitTextStrokeWidth) > 0;
		if (!skip) out.set(el, ms.webkitTextFillColor || ms.color);
	}
	return out;
}

/**
 * The properties a change of `color` can reach, found once per document: setting an element's color changes only values
 * that carry a color. So: every property whose computed value echoes a probe's unusual color (each one that follows
 * currentcolor by default), every property named for a color, and the ones that hold an author's currentcolor inside an
 * image, a shadow, a filter or a mask. Reading these instead of all ~400 properties is what keeps a bullet-heavy deck at
 * main's speed; a property outside the set cannot change when only color changes.
 */
function colorReach(doc) {
	const probe = doc.createElement('div');
	probe.style.setProperty('color', 'rgb(1, 2, 3)', 'important');
	(doc.body || doc.documentElement).appendChild(probe);
	const cs = gcs(probe);
	const out = new Set(['box-shadow', 'text-shadow', 'background-image', 'border-image-source', 'list-style-image', 'filter',
		'backdrop-filter', 'mask-image', '-webkit-mask-image', '-webkit-mask-box-image-source', '-webkit-box-reflect', 'content']);
	// A SHORTHAND only restates its longhands, which are read on their own; leaving it in compares the same color twice
	// and refuses on it (some Chromium builds list `text-decoration` among computed properties, and its value embeds the
	// color: every item on CI was refused on it). A property is a shorthand when setting it expands to several longhands.
	const scratch = doc.createElement('div');
	const shorthand = (prop) => { scratch.removeAttribute('style'); scratch.style.setProperty(prop, 'initial'); return scratch.style.length > 1; };
	for (let i = 0; i < cs.length; i++) {
		const prop = cs[i];
		if ((prop.includes('color') || cs.getPropertyValue(prop).includes('rgb(1, 2, 3)')) && !shorthand(prop)) out.add(prop);
	}
	// What `paintsWith` reads to tell whether a color paints: each color's own style and width, and the text lines.
	for (const prop of [...out]) if (prop.endsWith('-color')) {
		const base = prop.slice(0, -'-color'.length);
		for (const k of [`${base}-style`, `${base}-width`]) if (cs.getPropertyValue(k) !== '') out.add(k);
	}
	for (const k of ['text-decoration-line', 'text-emphasis-style', '-webkit-text-stroke-width']) out.add(k);
	probe.remove();
	return [...out];
}

/** The `props` of an element or pseudo-element, as one string per property. */
function fullStyle(el, pseudo, props) {
	const cs = gcs(el, pseudo);
	const out = new Map();
	for (const prop of props) out.set(prop, cs.getPropertyValue(prop));
	// The map only: the declaration itself is live and would answer later reads with later values.
	return { props: out };
}

const OWN_PSEUDOS = ['', '::marker', '::before', '::after', '::first-line', '::first-letter'];
const DESCENDANT_PSEUDOS = ['', '::before', '::after', '::marker', '::first-line', '::first-letter'];

/** The item's own boxes and every descendant's, read for the properties a color change can reach. */
function readScope(el, props) {
	const out = OWN_PSEUDOS.map((p) => ({ el, pseudo: p, ...fullStyle(el, p, props) }));
	for (const c of el.querySelectorAll('*')) for (const p of DESCENDANT_PSEUDOS) out.push({ el: c, pseudo: p, ...fullStyle(c, p, props) });
	return out;
}

const HIDDEN = 'rgba(0, 0, 0, 0)';

/**
 * Is this one difference between the fill hide (main's photo) and the color hide one the color hide is MEANT to make?
 * The item's own text color and fill; the marker's paint coming back; the item's first line and first letter going
 * transparent (an author color there stays, so it is refused); and any currentcolor-following value that paints nothing.
 * Everything else, on the item, its pseudo-elements and every descendant, is a difference main's photo would not have.
 */
function intended(box, after, prop, markerPaint) {
	if (box.el !== after.el) return false;
	const v = after.props.get(prop);
	if (box.pseudo === '' && box.isItem && ['color', '-webkit-text-fill-color'].includes(prop)) return true;
	if (box.pseudo === '::marker' && box.isItem && (prop === 'color' || prop === '-webkit-text-fill-color')) return v === markerPaint;
	if ((box.pseudo === '::first-line' || box.pseudo === '::first-letter') && box.isItem && (prop === 'color' || prop === '-webkit-text-fill-color')) return v === HIDDEN;
	// A value that painted nothing BEFORE and paints nothing after: judged on both, or a currentcolor paint that the
	// switch turned transparent would pass as "paints nothing" (a first-letter badge vanished; the red team).
	if (box.isItem && ['', '::marker', '::first-line', '::first-letter'].includes(box.pseudo)) return !paintsWith((p) => box.props.get(p), prop) && !paintsWith((p) => after.props.get(p), prop);
	return false;
}

/**
 * THE MARKER PASS, after main's whole hide is in place. For each list item that draws a marker: read the item, its
 * pseudo-elements and every descendant whole; switch the item to the color hide (color transparent, fill following it,
 * the marker's color restored, descendants' colors and the item's own box paints pinned to what they read); read them
 * all again; keep it only if every difference is an `intended` one, else put the fill hide back. So "never worse than
 * main" holds by construction: a case nobody listed costs the item its marker, as on main, and never its photo.
 *
 * BATCHED, because every computed-style read after a write recomputes the document's styles: one item at a time cost a
 * bullet-heavy deck 2.6 to 3.2 times main's export (the red team's 500- and 2000-item decks). All items are read, then
 * all are switched, then all are read again; the items that fail are put back and the rest read again, until a round
 * finds no failure. A nested item still switched answers for its own subtree, so its parent's check skips it (and
 * checks it again once it is put back). Each pinned (element, property) has one owner, the first item to pin it, and an item never pins a
 * descendant that is itself tried (it sets its own color), so putting one item back cannot undo another's pin; an item
 * that loses a pin that way fails its next read and goes back too.
 * Returns the items kept and, for the report, a count of the first difference that refused each of the others.
 */
function markerPass(textEls, markerSnap, sheet, set) {
	const items = [...textEls].filter((el) => markerSnap.has(el));
	if (!items.length) return { kept: new Set(), refused: {} };
	const props = colorReach(items[0].ownerDocument);
	const tried = new Set(items);
	const refused = {};
	// Which (element, property) an item already pinned this pass: the first item owns it.
	const owned = new Map();
	// One item's own writes, as [element, property, value before], so it can be put back without touching another's.
	const writes = new Map();
	const pin = (item, el, prop, value) => {
		if (!owned.has(el)) owned.set(el, new Set());
		if (owned.get(el).has(prop)) return;
		owned.get(el).add(prop);
		writes.get(item).push([el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
		set(el, prop, value);
	};
	// Phase 1: read every item whole, in main's state (reads only, so one style recalc).
	const before = new Map(items.map((el) => [el, readScope(el, props)]));
	// Phase 2: switch every item (writes only).
	items.forEach((el, n) => {
		const markerPaint = markerSnap.get(el);
		const scope = before.get(el);
		const own = scope.slice(0, OWN_PSEUDOS.length);
		writes.set(el, []);
		const sel = `[${DRAWN_MARKER}="${n}"]`;
		sheet.insertRule(`${sel}::marker{color:${markerPaint}!important}`, sheet.cssRules.length);
		for (const b of own) if (b.pseudo === '::before' || b.pseudo === '::after') sheet.insertRule(`${sel}${b.pseudo}{color:${b.props.get('color')}!important}`, sheet.cssRules.length);
		for (const b of scope.slice(OWN_PSEUDOS.length)) if (b.pseudo === '' && !tried.has(b.el)) pin(el, b.el, 'color', b.props.get('color'));
		for (const prop of ITEM_PAINTS) if (paintsWith((p) => own[0].props.get(p), prop)) pin(el, el, prop, own[0].props.get(prop));
		el.setAttribute(DRAWN_MARKER, String(n));
		pin(el, el, 'color', 'transparent');
		pin(el, el, '-webkit-text-fill-color', 'currentcolor');
	});
	// Phase 3: read the live items again; put back the ones with an unintended difference; repeat until none fails.
	const live = new Set(items);
	for (;;) {
		const failed = [];
		for (const el of live) {
			const b4 = before.get(el);
			const after = readScope(el, props);
			let why = after.length === b4.length ? '' : 'scope';
			// A nested item that is itself switched answers for its own subtree: skip it here while it is live.
			const nestedLive = (c) => { for (let e = c; e && e !== el; e = e.parentElement) if (live.has(e)) return true; return false; };
			for (let i = 0; !why && i < b4.length; i++) {
				if (i >= OWN_PSEUDOS.length && nestedLive(b4[i].el)) continue;
				const box = { ...b4[i], isItem: i < OWN_PSEUDOS.length };
				for (const [prop, v] of b4[i].props) {
					if (after[i].props.get(prop) === v) continue;
					if (!intended(box, after[i], prop, markerSnap.get(el))) { why = `${box.isItem ? 'item' : 'descendant'}${b4[i].pseudo} ${prop}`; break; }
				}
			}
			if (why) failed.push([el, why]);
		}
		if (!failed.length) break;
		for (const [el, why] of failed) {
			refused[why] = (refused[why] || 0) + 1;
			live.delete(el);
			// Put this item's own writes back (newest first); its rules stop matching once its attribute goes.
			for (const [e, prop, v, pr] of writes.get(el).reverse()) {
				if (v) e.style.setProperty(prop, v, pr); else e.style.removeProperty(prop);
				owned.get(e)?.delete(prop);
			}
			el.removeAttribute(DRAWN_MARKER);
		}
	}
	return { kept: live, refused };
}
