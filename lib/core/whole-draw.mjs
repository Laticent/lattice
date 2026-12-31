// lib/core/whole-draw.mjs — draw an SVG image WHOLE: every picture in it is there, or the caller is told which is not.
//
// The slide camera draws a slide as an SVG loaded into an <img>, with every picture inside it as a `data:` URL. Browsers differ in when such a
// picture can be drawn, and three facts, measured in Chromium, Firefox and WebKit, explain every picture an export has lost
// (engineering/decisions/2026-12-30-whole-draw.md):
//
//   1. A picture DIRECTLY in the slide can be drawn once the image's `load` event has fired. `img.decode()` alone is too early: Firefox
//      answers it before a drawing (an SVG picture) inside the image is ready.
//   2. A picture inside a drawing inside the slide (a photo in a logo), TWO levels down, can be late in every browser, and nothing says when it
//      is ready: not `load`, not `decode()`, not `decoding="sync"`. Drawing the SAME image again a frame or two later shows it, in every use.
//   3. WebKit starts decoding a large bitmap only when it is first drawn, and it too is there in a later draw.
//
// So there is one path and no question about which browser this is. The image is waited for by its `load` event (`loadPicture`), and then THE DRAW
// PROVES ITSELF (`drawWhole`). A strip under the slide, in the SAME image, holds a witness for every picture:
//
//   a picture on the slide     one inked pixel of it.
//   a picture inside a logo    one pixel of the logo that this picture changes, beside the same pixel of a TWIN: the same logo with its pictures
//                              clear. Until the picture arrives the two are equal, whatever it looks like. One that changes no pixel by even one level has
//                              nothing to lose.
//
// The strip is drawn until every witness is there. Only then is the slide painted, and the strip is asked once more. A logo is never converted: it stays
// the author's file, sharp at any size, in any use. The witness has to live in the slide's own image: WebKit keeps one decode per picture and use, so
// a check in an image of its own proved a bitmap as a picture and, by doing that, dropped its decode as a mask.

import { cssUrlSpans } from './css-url-spans.mjs';

/** How long one slide may wait for a bitmap that never arrives before it ships without it, and the caller hears its address. */
export const WHOLE_DEADLINE_MS = 8000;
/** The same for a slide whose every missing bitmap already used up a whole wait on another slide: one bad logo in 40 headers must not cost 40 waits. */
const KNOWN_LATE_MS = 500;
/** A tab that is not on screen gets no frames: the next try is then this long away. */
const NO_FRAME_MS = 50;
/** A logo is read at this many pixels along its longer side; one with a picture that shows no trace there, once more at the second. */
const READ_EDGES = [240, 1024];
/** Two pictures in a logo that cover each other are told apart by color, and a difference under this many levels of 255 is not one to go by. */
const CLEAR_DIFFERENCE = 8;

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

/**
 * The declaration an address stands in, read back from it: its property (`decl`, empty outside one) and whether it is in an `image-set(…)`, whose own
 * densities stand (`set`). `last`: the address before it. A name read wrong, after a string with a `;` in it, is only ever one
 * that could be a mask, which costs a second witness.
 */
function placeOf(css, from, last) {
	const start = Math.max(last?.to ?? 0, from - 500);
	const before = css.slice(start, from).toLowerCase();
	const own = before.slice(Math.max(...[...';{}'].map((c) => before.lastIndexOf(c))) + 1);
	const words = own.slice(own.lastIndexOf('*/') + 1); // after a comment in front of the property, not one in its value
	const named = words.includes(':') ? words.slice(own.includes('*/') ? 1 : 0) : own;
	const set = own.includes('image-set(');
	if (own.length === before.length && start === last?.to) return { decl: last.decl, set: set || last.set };
	return { decl: named.includes(':') ? named.slice(0, named.indexOf(':')).trim() : '', set };
}

/**
 * Every `data:` address in a piece of CSS, in order. `picture` is false for a font, and for an address outside a declaration. `dataOf`: the bytes that will
 * stand in for an address, so a page's sheet is read once, before its fonts are written into it, and not again for every slide.
 */
export function cssPictures(css, dataOf = (address) => address) {
	const out = [];
	let last = null;
	for (const { from, to, value, fontFace } of cssUrlSpans(css)) {
		const { decl, set } = placeOf(css, from, last);
		last = { to, decl, set };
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
		// `density` keeps the size the picture had by itself, wherever the slide asks for that (`auto`, `content`).
		out += css.slice(at, p.from) + (p.set || !to.density ? `url("${to.url}")` : `image-set(url("${to.url}") ${to.density}x)`);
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

/** Put another picture in the place of each one that `change(url)` answers for, on one element. */
function rewriteElement(el, change) {
	const inCss = (css) => rewriteCss(css, (url) => change(url) && { url: change(url) });
	if (el.localName === 'style') {
		el.textContent = inCss(el.textContent);
		return;
	}
	const style = el.getAttribute('style');
	if (style) el.setAttribute('style', inCss(style));
	for (const { attr, url } of attributePictures(el)) if (change(url)) el.setAttribute(attr, el.getAttribute(attr).trim().replace(url, () => change(url)));
}

/** A drawing's root element, when it holds a picture or another drawing; null for a plain one. A font in it is never late (measured), so it does not count. */
export function holdingRoot(url) {
	if (!isDrawing(url)) return null;
	const text = drawingText(url);
	if (!/data:/i.test(text)) return null;
	const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
	return root.localName === 'svg' && picturesUnder(root).some((p) => p.picture) ? root : null;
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

// ── WHAT A LOGO HOLDS ─────────────────────────────────────────────────────────────────────────────────

const HELD = new Map();
const HELD_MAX = 64;
/** What `readHeld` says of a drawing, read once: a logo in every slide's header is one read. */
function heldIn(url) {
	const key = keyOf(url);
	let held = HELD.get(key);
	if (!held) {
		held = readHeld(url);
		held.catch(() => HELD.delete(key));
		HELD.set(key, held);
		if (HELD.size > HELD_MAX) HELD.delete(HELD.keys().next().value);
	}
	return held;
}

const svgText = (root) => new XMLSerializer().serializeToString(root);
const asUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** An empty drawing that takes the room this picture takes, so nothing around it moves. Rejects when the picture cannot be read. */
async function clearOf(url) {
	let says;
	if (isDrawing(url)) {
		drop(await loadPicture(url));
		const own = new DOMParser().parseFromString(drawingText(url), 'image/svg+xml').documentElement;
		says = ['width', 'height', 'viewBox', 'preserveAspectRatio'].filter((a) => own.hasAttribute(a)).map((a) => `${a}="${own.getAttribute(a).replace(/["&<]/g, '')}"`).join(' ');
	} else {
		const { w, h } = await factsOf(url); // read for its own witness too, so it is decoded once
		says = `width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`;
	}
	return asUrl(`<svg xmlns="http://www.w3.org/2000/svg" ${says}/>`);
}

/** Every picture a drawing holds, at any depth, with an empty one its size (`clears`). One only a style sheet names and that cannot be read is left out. */
async function picturesHeld(root, clears = new Map()) {
	for (const { url, picture, sheet } of picturesUnder(root)) {
		if (!picture || clears.has(url)) continue;
		try {
			clears.set(url, await clearOf(url));
		} catch (err) {
			if (!sheet) throw err;
			continue;
		}
		const inner = holdingRoot(url);
		if (inner) await picturesHeld(inner, clears);
	}
	return clears;
}

/** The drawing with some of its pictures empty, at any depth. `clearFor(url)`: the empty one to put there, or nothing to keep it. */
function emptied(root, clearFor) {
	const copy = root.cloneNode(true);
	for (const el of new Set(picturesUnder(copy).map((p) => p.el))) {
		rewriteElement(el, (url) => {
			const inner = !clearFor(url) && holdingRoot(url);
			return inner ? asUrl(svgText(emptied(inner, clearFor))) : clearFor(url);
		});
	}
	return copy;
}

/** A drawing's pixels, drawn whole. */
async function pixelsOf(root, { w, h }, density) {
	const copy = root.cloneNode(true);
	copy.setAttribute('width', w);
	copy.setAttribute('height', h);
	const { canvases, missing } = await drawWhole(svgText(copy), picturesUnder(copy), Math.ceil(w), Math.ceil(h), [density], (img, H) => {
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(w * density));
		canvas.height = Math.max(1, Math.round(h * density));
		canvas.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, Math.ceil(w) * density, H * density);
		return canvas;
	});
	if (missing.length) throw new Error('a picture inside this drawing was never drawn');
	const [{ width, height }] = canvases;
	const { data } = canvases[0].getContext('2d').getImageData(0, 0, width, height);
	canvases[0].width = 0;
	return { width, height, data };
}

/** How far apart two pixels are, in levels of 255, as they would look on black and on nothing. `alpha`: by how solid they are alone, which is all a mask uses. */
function apart(a, i, b, j, alpha) {
	let most = Math.abs(a[i + 3] - b[j + 3]);
	if (!alpha) for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(a[i + c] * a[i + 3] - b[j + c] * b[j + 3]) / 255);
	return most;
}

/**
 * The pixel of a drawing one picture in it changes most, or null when it changes none. A pixel no other picture touches is taken first (`alone`): there the
 * twin tells whether it has arrived. `less`: the drawing without this picture, `bare`: without any.
 */
export function tellingPixel(full, less, bare, alpha) {
	const { width, height, data } = full;
	const best = { alone: null, shared: null };
	for (let i = 0; i < data.length; i += 4) {
		const own = apart(data, i, less.data, i, alpha);
		if (own < 1) continue;
		const kind = apart(less.data, i, bare.data, i, false) < 1 ? 'alone' : 'shared';
		if (best[kind] && own <= best[kind].by) continue;
		// Its neighbors count too: a pixel on an edge is another color when the logo is drawn at another size.
		const p = i / 4;
		const x = p % width;
		const y = (p - x) / width;
		const beside = [x && i - 4, x < width - 1 && i + 4, y && i - width * 4, y < height - 1 && i + width * 4].filter((n) => n !== false && n !== 0);
		const by = Math.min(own, own / 4 + Math.min(...beside.map((n) => apart(data, n, less.data, n, alpha))));
		if (!best[kind] || by > best[kind].by) best[kind] = { by, x, y, full: [...data.slice(i, i + 4)], less: [...less.data.slice(i, i + 4)], alone: kind === 'alone' };
	}
	return best.alone || (best.shared?.by >= CLEAR_DIFFERENCE ? best.shared : null);
}

/** For every picture a drawing holds, the pixels that tell it has arrived: `ink` where the drawing is shown, `mask` where it is a mask. And the twin. */
async function readHeld(url) {
	const root = holdingRoot(url);
	const clears = await picturesHeld(root);
	const img = await loadPicture(url);
	const [w, h] = [img.naturalWidth || 300, img.naturalHeight || 150];
	drop(img);
	const none = emptied(root, (u) => clears.get(u));
	let open = [...clears.keys()];
	const told = [];
	for (const edge of READ_EDGES) {
		const density = edge / Math.max(w, h);
		const read = (r) => pixelsOf(r, { w, h }, density);
		const full = await read(root);
		const bare = await read(none);
		const still = [];
		for (const one of open) {
			const less = clears.size === 1 ? bare : await read(emptied(root, (u) => (u === one ? clears.get(u) : null)));
			const [ink, mask] = [false, true].map((alpha) => {
				const at = tellingPixel(full, less, bare, alpha);
				return at && { ...at, density };
			});
			if (ink) told.push({ ink, mask });
			else still.push(one);
		}
		open = still;
		if (!open.length) break;
	}
	return { w, h, told, twin: asUrl(svgText(none)) };
}

/** Has the picture arrived? `at`: the cell that shows the logo; `twin`: the one that shows its twin. */
export function arrived(data, at, twin, { full, less, alone }, alpha) {
	const toFull = apart(data, at, full, 0, alpha);
	if (!alone) return toFull < apart(data, at, less, 0, alpha);
	const toTwin = apart(data, at, data, twin, alpha);
	return toTwin > 0 && toFull <= Math.max(CLEAR_DIFFERENCE, toTwin / 2); // another pixel than the twin's, and the picture's
}

/** The witnesses of the pictures inside the logos on a slide. */
async function heldWitnesses(pictures, cells) {
	const logos = new Map();
	for (const p of pictures) if (p.picture && isDrawing(p.url)) logos.set(p.url, [...(logos.get(p.url) || []), p]);
	const witnesses = [];
	const read = await Promise.all([...logos.keys()].map((url) => (holdingRoot(url) ? heldIn(url).catch(() => 'unreadable') : null)));
	[...logos].forEach(([url, uses], i) => {
		const held = read[i];
		if (!held) return;
		if (held === 'unreadable') {
			if (uses.some((p) => !p.sheet)) witnesses.push({ url, there: null });
			return;
		}
		const { w, h, told, twin } = held;
		const both = [url, twin].map(inMarkup);
		const add = (pixel, alpha) => {
			const at = cells.length;
			// At the size it was read at, so this is the very pixel that was read: a hairline falls elsewhere at another size.
			const box = `position:absolute;left:${-pixel.x}px;top:${-pixel.y}px;width:${w}px;height:${h}px;transform:scale(${pixel.density});transform-origin:0 0;max-width:none`;
			for (const src of both) cells.push(alpha ? `<div style="${box};background:#000;-webkit-mask:url('${src}') 0 0/100% 100%;mask:url('${src}') 0 0/100% 100%"></div>` : `<img src="${src}" style="${box}"/>`);
			witnesses.push({ url, there: (data) => arrived(data, at * 4, (at + 1) * 4, pixel, alpha) });
		};
		for (const { ink, mask } of told) {
			add(ink, false);
			if (mask && uses.some((p) => !p.plain)) add(mask, true);
		}
	});
	return witnesses;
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
			if (drawn) witnesses.push({ url, there: null }); // it cannot be read at all
			continue;
		}
		if (!facts.at) continue;
		const box = `position:absolute;left:${-facts.at[0] * k}px;top:${-facts.at[1] * k}px;width:${facts.w * k}px;height:${facts.h * k}px;max-width:none`;
		const src = inMarkup(url);
		const mine = [`<img src="${src}" style="${box}"/>`];
		if (mask) mine.push(`<div style="${box};background:#000;-webkit-mask:url('${src}') 0 0/100% 100%;mask:url('${src}') 0 0/100% 100%"></div>`);
		const own = mine.map((_m, i) => (cells.length + i) * 4 + 3);
		witnesses.push({ url, there: (data) => own.every((at) => data[at]) });
		cells.push(...mine);
	}
	witnesses.push(...(await heldWitnesses(pictures, cells)));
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

/** The next frame, or a moment when this tab is not on screen and gets none. */
const nextFrame = () =>
	new Promise((resolve) => {
		requestAnimationFrame(resolve);
		setTimeout(resolve, NO_FRAME_MS);
	});

/**
 * Ask the strip on every frame until every picture is there, then paint, then ask once more: WebKit's paint can take a turn of its own
 * (`createImageBitmap`). Never paint before: WebKit keeps an SVG pattern as it was first painted, hole and all.
 * @template T
 * @param {{ check: () => string[], paint: () => T | Promise<T>, deadlineMs?: number | ((missing: string[]) => number), now?: () => number, wait?: () => Promise<void> }} o
 *   `check()`: the pictures not there yet
 * @returns {Promise<{ canvas: T, missing: string[] }>}  at the deadline, painted as it is
 */
export async function untilWhole({ check, paint, deadlineMs = WHOLE_DEADLINE_MS, now = () => performance.now(), wait = nextFrame }) {
	const start = now();
	const limit = typeof deadlineMs === 'function' ? deadlineMs : () => deadlineMs;
	for (;;) {
		let missing = check();
		const late = now() - start >= limit(missing);
		if (!missing.length || late) {
			const canvas = await paint();
			missing = check();
			if (!missing.length || late) return { canvas, missing };
			if (canvas?.width) canvas.width = 0; // about 15 MB, given back before the next one
		}
		await wait();
	}
}

/** The bitmaps that used up a whole wait, by `keyOf`. */
const LATE = new Set();
const waitFor = (missing) => (missing.length && missing.every((url) => LATE.has(keyOf(url))) ? KNOWN_LATE_MS : WHOLE_DEADLINE_MS);

/**
 * Draw SVG content, whole.
 * @param {string} content  what goes inside the root `<svg>`
 * @param {ReturnType<typeof picturesUnder>} pictures  the pictures in it
 * @param {number} w @param {number} h  its size in CSS px
 * @param {number[]} scales  device pixels per CSS pixel, one shot each
 * @param {(img: HTMLImageElement, height: number, scale: number) => HTMLCanvasElement | Promise<HTMLCanvasElement>} paint
 *   draws `img`, which is `height` CSS px tall (the slide and the strip under it), on a canvas of the slide's own size
 * @returns {Promise<{ canvases: HTMLCanvasElement[], missing: string[], late: Set<string> }>}  `missing`: the pictures that are not there; `late`: those of them that
 *   can be read and did not come in time
 */
export async function drawWhole(content, pictures, w, h, scales, paint) {
	const { witnesses, across, rows, strip } = await witnessesOf(pictures, w, h, Math.max(...scales));
	const unreadable = witnesses.filter((x) => !x.there).map((x) => x.url);
	const proved = witnesses.filter((x) => x.there);
	const canvases = [];
	const late = new Set();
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
			return proved.filter((x) => !x.there(data)).map((x) => x.url);
		};
		const drawn = await untilWhole({ check, paint: () => paint(img, H, scale), deadlineMs: waitFor });
		canvases.push(drawn.canvas);
		for (const url of drawn.missing) {
			late.add(url);
			LATE.add(keyOf(url));
		}
		drop(img);
	}
	return { canvases, missing: [...new Set([...unreadable, ...late])], late };
}
