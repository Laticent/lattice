// lib/core/whole-draw.mjs — draw an SVG image WHOLE: every picture in it is there, or the caller is told which is not.
//
// The slide camera draws a slide as an SVG loaded into an <img>, with every picture inside it as a `data:` URL. Browsers differ in when such a
// picture can be drawn, and three facts, measured in Chromium, Firefox and WebKit, explain every picture an export has lost
// (engineering/decisions/2026-12-30-whole-draw.md):
//
//   1. A picture DIRECTLY in the slide can be drawn once the image's `load` event has fired. `img.decode()` alone is too early: Firefox
//      answers it before a drawing (an SVG picture) inside the image is ready.
//   2. A picture inside a drawing inside the slide, TWO levels down, can be late in every browser, and no event says when it is ready.
//   3. WebKit starts decoding a large bitmap only when it is first drawn. Drawing the same image again a moment later shows it.
//
// So there is one path and no question about which browser this is:
//
//   1. NOTHING IS TWO LEVELS DOWN (`oneLevel`). A drawing that holds anything (a picture, another drawing, a font) becomes a lossless bitmap at
//      the size the slide shows it, innermost first. A plain drawing stays a drawing, and stays sharp.
//   2. The image is waited for by its `load` event (`loadPicture`).
//   3. THE DRAW PROVES ITSELF (`drawWhole`). A strip under the slide, in the SAME image, shows one inked pixel of every bitmap: its witness.
//      The slide counts as whole only when every witness is there just before and just after it is drawn; else it is drawn again. The witness
//      has to live in the slide's own image: WebKit keeps one decode per picture and use, so a check in an image of its own proved a bitmap as a
//      picture and, by doing that, dropped its decode as a mask.

import { cssUrlSpans } from './css-url-spans.mjs';

/** How long one slide may wait for a bitmap that never arrives before it ships without it, and the caller hears its address. */
export const WHOLE_DEADLINE_MS = 8000;
/** The same for a slide whose every missing bitmap already used up a whole wait on another slide: one bad logo in 40 headers must not cost 40 waits. */
const KNOWN_LATE_MS = 500;
/** The pause between two draws. A timer, not `requestAnimationFrame`: a background tab never paints. */
const REDRAW_MS = 15;
/** The longest edge of a drawing made a bitmap, in pixels: a full slide at 2x is 2560, a 4K one 3840. */
const MAX_FLAT_EDGE = 4096;

const isDrawing = (url) => /^data:image\/svg/i.test(url);

/** A picture, loaded: the `load` event, because `decode()` alone answers too early (above). Rejects when it cannot be read. */
export function loadPicture(url) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('the picture could not be read'));
		img.src = url;
	});
}

/** Let go of a picture's decoded copy now, not when the browser next collects garbage. */
const drop = (img) => img?.removeAttribute('src');

/**
 * SVG text as a `data:` URL. Not a `blob:` one: a blob: image taints the canvas (foreignObject content is cross-origin to it), and from a file://
 * page it is cross-origin outright. The browser writes the base64: a slide's SVG is megabytes, and encoding it in script cost more than drawing it.
 */
export function svgUrl(svg) {
	return new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(r.result);
		r.onerror = () => reject(r.error);
		r.readAsDataURL(new Blob([svg], { type: 'image/svg+xml' }));
	});
}

/** The text of a `data:` drawing. */
export function drawingText(url) {
	const comma = url.indexOf(',');
	const body = url.slice(comma + 1);
	if (/;\s*base64\s*$/i.test(url.slice(0, comma))) return new TextDecoder().decode(Uint8Array.from(atob(body.replace(/%([0-9a-f]{2})/gi, (_m, h) => String.fromCharCode(Number.parseInt(h, 16)))), (c) => c.charCodeAt(0)));
	try {
		return decodeURIComponent(body);
	} catch {
		return body; // a stray % in an unencoded drawing
	}
}

// ── WHERE THE PICTURES ARE ───────────────────────────────────────────────────────────────────────────
// Read from the ELEMENTS, never from the slide's text: a code block that shows `<img src="data:…">` is words.

const PICTURE_ELEMENTS = new Set(['img', 'image', 'feimage', 'input']);
const PICTURE_ATTRIBUTES = ['src', 'srcset', 'href', 'xlink:href'];
/** The properties that are sure not to be a mask. A custom property (`--logo-mask: url(…)`) can end up as one. */
const PLAIN_PICTURE = /^(?:background|background-image|border-image|border-image-source|content|list-style|list-style-image)$/;
const isData = (v) => /^\s*data:/i.test(v || '');

/** Is the address at `from` inside an `image-set(…)`, whose own densities stand? `last`: the address before it, and whether it was. */
function inImageSet(css, from, last) {
	const before = css.slice(last ? last.to : Math.max(0, from - 200), from).toLowerCase();
	const open = before.lastIndexOf('image-set(');
	if (/[;{}]/.test(before.slice(Math.max(0, open)))) return false;
	return open >= 0 || !!last?.set;
}

/**
 * Every `data:` address in a piece of CSS, in order. `picture` is false for a font, and for an address outside a declaration. `dataOf`: the bytes that will
 * stand in for an address, so a page's sheet is read once, before its fonts are written into it, and not again for every slide.
 */
export function cssPictures(css, dataOf = (address) => address) {
	const out = [];
	let last = null;
	for (const { from, to, value, fontFace, decl, inFunction } of cssUrlSpans(css)) {
		const set = inFunction && inImageSet(css, from, last);
		last = { to, set };
		const url = dataOf(value);
		// A custom property can end up inside an `image-set(…)`, where another one is not allowed.
		if (isData(url)) out.push({ url: url.trim(), from, to, set: set || decl.startsWith('--'), picture: !fontFace && !!decl, plain: PLAIN_PICTURE.test(decl) });
	}
	return out;
}

/** The CSS with its pictures changed: `change(url)` answers `{ url, density }`, or null to leave one as it is. */
export function rewriteCss(css, change) {
	let out = '';
	let at = 0;
	for (const p of cssPictures(css)) {
		const to = p.picture && change(p.url);
		if (!to) continue;
		// `density` keeps the size the picture had by itself, wherever the slide asks for that (`auto`, `content`): the bitmap has more pixels than it.
		out += css.slice(at, p.from) + (p.set ? `url("${to.url}")` : `image-set(url("${to.url}") ${to.density}x)`);
		at = p.to;
	}
	return at ? out + css.slice(at) : css;
}

/** The pictures one element carries in its attributes. */
function attributePictures(el) {
	if (!PICTURE_ELEMENTS.has(el.localName.toLowerCase())) return [];
	return PICTURE_ATTRIBUTES.filter((attr) => isData(el.getAttribute(attr))).map((attr) => {
		const value = el.getAttribute(attr).trim();
		return { el, attr, url: attr === 'srcset' ? value.split(/\s/)[0] : value, picture: true, plain: true, sheet: false };
	});
}

/** Every `data:` address the elements under `root` name: in an attribute, an inline style, or a `<style>` (`sheet`). `read`: style sheets already read. */
export function picturesUnder(root, read = new Map()) {
	const out = [];
	for (const el of [root, ...root.querySelectorAll('*')]) {
		out.push(...attributePictures(el));
		const sheet = el.localName === 'style';
		const css = sheet ? el.textContent : el.getAttribute('style');
		if (css) for (const p of read.get(el) ?? cssPictures(css)) out.push({ ...p, el, sheet });
	}
	return out;
}

/** Change the pictures of one element. `change(url)` answers `{ url, density, w, h }` (`w` and `h`: the size it had by itself), or null. */
function rewriteElement(el, change) {
	if (el.localName === 'style') {
		el.textContent = rewriteCss(el.textContent, change);
		return;
	}
	const style = el.getAttribute('style');
	if (style) el.setAttribute('style', rewriteCss(style, change));
	for (const { attr, url } of attributePictures(el)) {
		const to = change(url);
		if (!to) continue;
		if (attr === 'src' && el.localName === 'img') {
			el.setAttribute('srcset', `${to.url} ${to.density}x`);
			el.removeAttribute('src');
			continue;
		}
		el.setAttribute(attr, el.getAttribute(attr).trim().replace(url, () => to.url));
		if (attr.endsWith('href') && !el.hasAttribute('width') && !el.hasAttribute('height')) for (const side of ['width', 'height']) el.setAttribute(side, to[side[0]]);
	}
}

/** A drawing's root element, when the drawing holds anything of its own (a picture, another drawing, a font); null for a plain one. */
export function holdingRoot(url) {
	if (!isDrawing(url)) return null;
	const text = drawingText(url);
	if (!/data:/i.test(text)) return null;
	const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
	return root.localName === 'svg' && picturesUnder(root).length ? root : null;
}

const stated = (root, side) => /^\s*\+?[\d.]/.test(root.getAttribute(side) || '') && !/%\s*$/.test(root.getAttribute(side));

/**
 * What a drawing says of its own size, in CSS px: `w` and `h`, null for a side it does not state, and `ratio`, null for one with no shape of its own. The browser
 * says it, from an `<img>` laid out off screen: a side can be in any unit, and with `preserveAspectRatio="none"` Chromium gives a drawing no shape while
 * Firefox and WebKit do. `boxed`: it has a `viewBox`, so it scales as one whole; `even`: and that has the drawing's own shape, so nothing is cut or stretched.
 */
export async function naturalSize(url, root) {
	const img = await loadPicture(url);
	const [, , vw, vh] = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
	const boxed = vw > 0 && vh > 0;
	const lay = (width) => {
		img.style.cssText = `all:initial;position:fixed;visibility:hidden;width:${width}`;
		return img.getBoundingClientRect();
	};
	document.documentElement.append(img);
	const own = lay('auto');
	const [w, h] = [stated(root, 'width') ? own.width : null, stated(root, 'height') ? own.height : null];
	// With a shape it is 300 px tall here, and with none 150, the height of any picture that has none.
	const shaped = boxed && Math.abs(lay(`${(300 * vw) / vh}px`).height - 300) < 1;
	img.remove();
	drop(img);
	const even = boxed && !root.hasAttribute('preserveAspectRatio') && (!(w && h) || Math.abs((w / h) * (vh / vw) - 1) < 0.01);
	return { w, h, ratio: w && h ? w / h : shaped ? vw / vh : null, boxed, even };
}

// ── WITNESSES ─────────────────────────────────────────────────────────────────────────────────────────

const FACTS = new Map();
const FACTS_MAX = 64;
/** A picture no part of which is more solid than this (3%) is not checked: its witness could round to nothing, and a hole there cannot be seen. */
const FAINT = 8;
/**
 * A short name for a picture's bytes: its length and a 128-bit hash of ALL of it. Never the address itself: the memo would hold
 * megabytes of base64 after the export. Never a sample of it: two logos around one photo differ in a few letters, and one was drawn for the other.
 */
export function keyOf(url) {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	let c = 0x9e3779b9;
	let d = 0x85ebca6b;
	for (let i = 0; i < url.length; i++) {
		const x = url.charCodeAt(i);
		a = Math.imul(a ^ x, 2654435761);
		b = Math.imul(b ^ x, 1597334677);
		c = Math.imul(c ^ x, 3266489917) ^ (c >>> 15);
		d = Math.imul(d ^ x, 668265263) ^ (d >>> 13);
	}
	return [url.length, a, b, c, d].map((n) => (n >>> 0).toString(36)).join('.');
}

/** A bitmap's size and one pixel of it that has ink, or null for one that is all but clear (there is nothing to miss). Read once per picture. */
function factsOf(url) {
	const key = keyOf(url);
	let facts = FACTS.get(key);
	if (!facts) {
		facts = readFacts(url);
		facts.catch(() => FACTS.delete(key));
		keepFacts(key, facts);
	}
	return facts;
}

function keepFacts(key, facts) {
	FACTS.set(key, facts);
	if (FACTS.size > FACTS_MAX) FACTS.delete(FACTS.keys().next().value);
}

/** A host that has just drawn this picture says what it is, so it is not decoded again to find out. `at`: a pixel of it that has ink. */
export function knowPicture(url, { w, h, at }) {
	keepFacts(keyOf(url), Promise.resolve({ w, h, at }));
}

async function readFacts(url) {
	const img = await loadPicture(url);
	try {
		const w = img.naturalWidth;
		const h = img.naturalHeight;
		if (/^data:image\/jpe?g/i.test(url)) return { w, h, at: [w >> 1, h >> 1] }; // a JPEG has no clear pixel, so it is not read
		const strip = document.createElement('canvas');
		strip.width = w;
		strip.height = Math.min(16, h);
		const g = strip.getContext('2d', { willReadFrequently: true });
		// From the middle out: most pictures have ink there, and one strip answers.
		const count = Math.ceil(h / strip.height);
		const rows = [...Array(count).keys()].sort((a, b) => Math.abs(a - (count >> 1)) - Math.abs(b - (count >> 1)));
		let most = FAINT - 1; // the most solid pixel so far: a soft shadow has no solid one
		let at = null;
		for (const row of rows) {
			const y = row * strip.height;
			g.clearRect(0, 0, w, strip.height);
			g.drawImage(img, 0, -y);
			const { data } = g.getImageData(0, 0, w, Math.min(strip.height, h - y));
			for (let i = 3; i < data.length; i += 4) {
				if (data[i] <= most) continue;
				const p = (i - 3) / 4;
				most = data[i];
				at = [p % w, y + Math.floor(p / w)];
				if (most >= 128) return { w, h, at };
			}
		}
		return { w, h, at };
	} finally {
		drop(img);
	}
}

/** An address safe inside an attribute and inside `url('…')`: a picture written out by hand can hold quotes, and they would end either. */
const inMarkup = (url) => url.replace(/[\s"'()<>\\]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).replaceAll('&', '&amp;');

/** The bitmaps to prove, one entry each: `mask`, when a use of it may be a mask; `drawn`, when the slide itself names it and not only a style sheet. */
function bitmapsOf(pictures) {
	const uses = new Map();
	for (const { url, picture, plain, sheet } of pictures) {
		if (!picture || isDrawing(url)) continue;
		const use = uses.get(url) || { mask: false, drawn: false };
		use.mask ||= !plain;
		use.drawn ||= !sheet;
		uses.set(url, use);
	}
	return uses;
}

/** The strip's markup, and the bitmaps it stands for. Each witness is one CSS pixel; `across` of them sit in each of the strip's `rows`. */
async function witnessesOf(pictures, w, h, scale) {
	const witnesses = [];
	const cells = [];
	// WebKit's decode serves draws up to the size it was made for, so a witness is drawn at least as large as the slide draws the bitmap.
	const k = Math.max(2, scale);
	for (const [url, { mask, drawn }] of bitmapsOf(pictures)) {
		const facts = await factsOf(url).catch(() => null);
		if (!facts) {
			if (drawn) witnesses.push({ url, cells: null }); // it cannot be read at all
			continue;
		}
		if (!facts.at) continue;
		const box = `position:absolute;left:${-facts.at[0] * k}px;top:${-facts.at[1] * k}px;width:${facts.w * k}px;height:${facts.h * k}px;max-width:none`;
		const src = inMarkup(url);
		const mine = [`<img src="${src}" style="${box}"/>`];
		if (mask) mine.push(`<div style="${box};background:#000;-webkit-mask:url('${src}') 0 0/100% 100%;mask:url('${src}') 0 0/100% 100%"></div>`);
		witnesses.push({ url, cells: mine.map((_m, i) => cells.length + i) });
		cells.push(...mine);
	}
	const across = Math.max(1, Math.floor(w));
	const rows = Math.ceil(cells.length / across);
	const strip = rows
		? `<foreignObject x="0" y="${h}" width="${w}" height="${rows}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;height:${rows}px;overflow:hidden">${cells.map((c, i) => `<div style="position:absolute;left:${i % across}px;top:${Math.floor(i / across)}px;width:1px;height:1px;overflow:hidden">${c}</div>`).join('')}</div></foreignObject>`
		: '';
	return { witnesses, across, rows, strip };
}

/** Every common scale (1, 1.5, 2, a 0.375 thumbnail) makes this many CSS pixels a whole number of device pixels. */
const STRIP = 8;
/**
 * The strip's height in CSS pixels: whole device pixels at every scale. A fraction moved a small shot's text by a pixel in Firefox and WebKit. The same height
 * for a slide and its thumbnail, so they are one image and the browser lays it out once.
 */
export function stripHeight(scale, rows = 1) {
	const least = Math.ceil(rows / STRIP) * STRIP;
	for (let n = least; n < least + 100; n++) if (Math.abs(n * scale - Math.round(n * scale)) < 1e-6) return n;
	return least;
}

/**
 * Draw until whole. `check()` answers the bitmaps not there yet; `paint()` draws the slide. The check runs before AND after: WebKit's paint can take a
 * turn of its own (`createImageBitmap`), and a bitmap that lands in that turn is in the strip but not in the slide.
 * @template T
 * @param {{ check: () => string[], paint: () => T | Promise<T>, deadlineMs?: number | ((missing: string[]) => number), now?: () => number, wait?: (ms: number) => Promise<void> }} o
 * @returns {Promise<{ canvas: T, missing: string[] }>}
 */
export async function untilWhole({ check, paint, deadlineMs = WHOLE_DEADLINE_MS, now = () => performance.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
	const start = now();
	const limit = typeof deadlineMs === 'function' ? deadlineMs : () => deadlineMs;
	let canvas;
	for (;;) {
		const before = check();
		if (canvas?.width) canvas.width = 0; // a try that was not whole: about 15 MB, given back before the next one
		canvas = await paint();
		const missing = check();
		if ((!before.length && !missing.length) || now() - start >= limit(missing)) return { canvas, missing };
		await wait(REDRAW_MS);
	}
}

/** The bitmaps that used up a whole wait, by `keyOf`. */
const LATE = new Set();
const waitFor = (missing) => (missing.length && missing.every((url) => LATE.has(keyOf(url))) ? KNOWN_LATE_MS : WHOLE_DEADLINE_MS);

/**
 * Draw SVG content that is one level deep, whole.
 * @param {string} content  what goes inside the root `<svg>`
 * @param {ReturnType<typeof picturesUnder>} pictures  the pictures in it
 * @param {number} w @param {number} h  its size in CSS px
 * @param {number[]} scales  device pixels per CSS pixel, one shot each
 * @param {(img: HTMLImageElement, height: number, scale: number) => HTMLCanvasElement | Promise<HTMLCanvasElement>} paint
 *   draws `img`, which is `height` CSS px tall (the slide and the strip under it), on a canvas of the slide's own size
 * @returns {Promise<{ canvases: HTMLCanvasElement[], missing: string[] }>}  `missing`: the bitmaps that never arrived
 */
export async function drawWhole(content, pictures, w, h, scales, paint) {
	const { witnesses, across, rows, strip } = await witnessesOf(pictures, w, h, Math.max(...scales));
	const unreadable = witnesses.filter((x) => !x.cells).map((x) => x.url);
	const proved = witnesses.filter((x) => x.cells);
	const canvases = [];
	const missing = new Set(unreadable);
	for (const scale of scales) {
		const H = h + (rows ? stripHeight(scale, rows) : 0);
		const img = await loadPicture(await svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${H}">${content}${strip}</svg>`));
		const seen = document.createElement('canvas');
		seen.width = across;
		seen.height = Math.max(1, rows);
		const g = seen.getContext('2d', { willReadFrequently: true });
		const check = () => {
			if (!rows) return [];
			g.clearRect(0, 0, across, rows);
			g.drawImage(img, 0, -h, w, H);
			const { data } = g.getImageData(0, 0, across, rows);
			return proved.filter((x) => x.cells.some((c) => !data[c * 4 + 3])).map((x) => x.url);
		};
		const drawn = await untilWhole({ check, paint: () => paint(img, H, scale), deadlineMs: waitFor });
		canvases.push(drawn.canvas);
		for (const url of drawn.missing) {
			missing.add(url);
			LATE.add(keyOf(url));
		}
		drop(img);
	}
	return { canvases, missing: [...missing] };
}

// ── ONE LEVEL ─────────────────────────────────────────────────────────────────────────────────────────

/** Give the drawing's root the size it is laid out at. One with no `viewBox` and a size of its own stretches to it, as a browser stretches it. */
function sizeRoot(root, own, { w, h }) {
	if (!root.getAttribute('viewBox') && own.w && own.h) {
		root.setAttribute('viewBox', `0 0 ${own.w} ${own.h}`);
		root.setAttribute('preserveAspectRatio', 'none');
	}
	root.setAttribute('width', w);
	root.setAttribute('height', h);
}

/** Is there ink outside the largest middle part of the canvas that has this shape? */
function inkBeside(canvas, ratio) {
	const { width, height } = canvas;
	const x = Math.floor(Math.max(0, width - height * ratio) / 2) - 1;
	const y = Math.floor(Math.max(0, height - width / ratio) / 2) - 1;
	const inked = (...area) => canvas.getContext('2d').getImageData(...area).data.some((v, i) => i % 4 === 3 && v);
	return (x > 0 && (inked(0, 0, x, height) || inked(width - x, 0, x, height))) || (y > 0 && (inked(0, 0, width, y) || inked(0, height - y, width, y)));
}

/** The size a drawing has where nothing around it says one. */
const loneSize = ({ w, h, ratio }) => {
	const wide = w ?? (ratio ? (h ?? 150) * ratio : 300);
	return { w: wide, h: h ?? (ratio ? wide / ratio : 150) };
};

/**
 * A drawing that holds more, as a bitmap of `density` pixels per CSS px. Rejects when it, or anything it draws, cannot be drawn.
 * `size`: how large it is drawn, by default its own size. `frame`: the part of it the slide shows, by default all.
 * `edge`: at least this many pixels along the longer side.
 * `bare`: answer null when it has ink beside its own shape, where browsers disagree about showing it.
 */
async function flatten(url, { density, size, frame, edge = 0, bare }) {
	const root = holdingRoot(url);
	const own = await naturalSize(url, root);
	const whole = size || loneSize(own);
	const { x, y, w, h } = frame || { x: 0, y: 0, ...whole };
	const k = Math.min(Math.max(density, edge / Math.max(w, h)), MAX_FLAT_EDGE / Math.max(w, h));
	const flat = new Map();
	for (const { url: inner, picture, sheet } of picturesUnder(root)) {
		if (!picture || flat.has(inner)) continue;
		flat.set(inner, null);
		try {
			// How large it is drawn in there is not known: enough pixels to fill the whole drawing.
			if (holdingRoot(inner)) flat.set(inner, await flatten(inner, { density: k, edge: Math.max(whole.w, whole.h) * k }));
			else drop(await loadPicture(inner)); // a picture that cannot be read leaves a hole nothing else would report
		} catch (err) {
			if (!sheet) throw err; // a sheet names pictures the drawing may never show
		}
	}
	for (const el of new Set(picturesUnder(root).map((p) => p.el))) rewriteElement(el, (u) => flat.get(u));
	sizeRoot(root, own, whole);
	const placed = `<g transform="translate(${-x} ${-y})">${new XMLSerializer().serializeToString(root)}</g>`;
	// Whole CSS pixels, or the strip under it lands between two and its witnesses fade.
	const [W, high] = [Math.ceil(w), Math.ceil(h)];
	const { canvases, missing } = await drawWhole(placed, picturesUnder(root), W, high, [k], (img, H) => {
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(w * k));
		canvas.height = Math.max(1, Math.round(h * k));
		const g = canvas.getContext('2d');
		g.scale(canvas.width / w, canvas.height / h);
		g.drawImage(img, 0, 0, W, H);
		g.getImageData(0, 0, 1, 1); // WebKit records a drawing and runs it later; reading a pixel runs it now
		return canvas;
	});
	if (missing.length) throw new Error('a picture inside this drawing was never drawn');
	if (bare && inkBeside(canvases[0], own.ratio)) return null;
	const png = canvases[0].toDataURL('image/png');
	canvases[0].width = 0;
	return { url: png, density: +k.toFixed(4), w, h };
}

// A logo in every slide's header is flattened once, not once per slide.
const FLAT = new Map();
const FLAT_MAX = 6;
/** `flatten`, kept: the last few, by the picture and the size. */
export function flattened(url, plan) {
	const key = JSON.stringify([plan.density, plan.size, plan.frame, plan.bare, keyOf(url)], (_k, v) => (typeof v === 'number' ? +v.toFixed(3) : v));
	let flat = FLAT.get(key);
	if (!flat) {
		flat = flatten(url, plan);
		FLAT.set(key, flat);
		flat.catch(() => FLAT.delete(key));
		if (FLAT.size > FLAT_MAX) FLAT.delete(FLAT.keys().next().value);
	}
	return flat;
}

/**
 * Make every drawing an element under `root` carries in an attribute, and that holds more, a bitmap, in place. The drawings CSS names are the host's to
 * place: only it knows the size each one is drawn at (slide-camera.mjs › `placeDrawings`).
 * @param {Element} root
 * @param {(el: Element) => (Parameters<typeof flatten>[1] & { placed?: () => void }) | undefined} planOf  how large that element draws it (`flatten`), and `placed`, called once the bitmap is
 *   there; one it cannot tell keeps its drawing
 * @param {(url: string, err: unknown) => void} [onMissing]  a drawing that could not be made one: it stays as it was
 * @param {Map<Element, ReturnType<typeof cssPictures>>} [read]  the pictures of style sheets the caller has already read
 * @param {Map<string, string>} [madeFrom]  filled in: which drawing each new bitmap was
 * @returns {Promise<ReturnType<typeof picturesUnder>>}  what is under it now
 */
export async function oneLevel(root, planOf, onMissing, read, madeFrom = new Map()) {
	const pictures = picturesUnder(root, read);
	for (const p of pictures) {
		const plan = p.attr && planOf(p.el);
		if (!plan || !holdingRoot(p.url)) continue;
		try {
			const flat = await flattened(p.url, plan);
			if (!flat) continue;
			madeFrom.set(flat.url, p.url);
			rewriteElement(p.el, (url) => (url === p.url ? flat : null));
			plan.placed?.();
			p.url = flat.url;
		} catch (err) {
			onMissing?.(p.url, err);
		}
	}
	return pictures;
}
