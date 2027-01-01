// lib/core/whole-draw.mjs — draw an SVG image WHOLE: every picture in it is there, or the caller is told which is not.
//
// The slide camera draws a slide as an SVG loaded into an <img>, every picture in it a `data:` URL. Three facts, measured in Chromium, Firefox and
// WebKit, explain every picture an export has lost (engineering/decisions/2026-12-30-whole-draw.md):
//
//   1. A picture DIRECTLY in the slide can be drawn once the image's `load` event has fired. `img.decode()` alone is too early: Firefox
//      answers it before a drawing (an SVG picture) inside the image is ready.
//   2. A picture inside a drawing inside the slide (a photo in a logo), TWO levels down, can be late in every browser, and nothing says when it
//      is ready: not `load`, not `decode()`, not `decoding="sync"`. Drawing the SAME image again a frame or two later shows it, in every use.
//   3. WebKit starts decoding a large bitmap only when it is first drawn, and it too is there in a later draw.
//
// So there is one path, whichever browser this is: wait for `load`, then THE DRAW PROVES ITSELF (`drawWhole`). A strip under the slide, in the SAME
// image, holds a witness for every picture. For one on the slide, an inked pixel of it. For one inside a logo, a pixel of the logo that it changes,
// beside the same pixel of a TWIN, the logo with its pictures clear: until the picture arrives the two are equal, whatever it looks like.
//
// The slide is painted only when every witness is there, and the strip is asked once more. A logo is never converted: it stays the author's file, sharp at
// any size. The witness lives in the slide's own image: WebKit keeps one decode per picture and use, so a check in another image would drop the slide's.
//
// THE PROOF IS ADVICE: "there", "missing" or "cannot tell". Only "missing" reaches a person: a picture that cannot be read, or one the check can see and
// the browser did not draw. A slide it cannot tell of is drawn without the proof. Nothing here can stop a slide from being drawn.

import { cssUrlSpans } from './css-url-spans.mjs';

/** How long one slide may wait for a bitmap that never arrives before it ships without it, and the caller hears its address. */
export const WHOLE_DEADLINE_MS = 8000;
const KNOWN_LATE_MS = 500; // the same when all that is missing used up a whole wait on another slide: one bad logo in 40 headers must not cost 40 waits
const DOUBT_MS = 500; // after this long without a photo in a logo, the check asks whether it can see that photo at all (`seeable`): it comes in a frame or three
/** What all the logos of one slide may cost to check, in letters of their addresses, one copy per photo. A logo of 30 photos would be read 30 times over. */
const HELD_BUDGET = 8e6;
const HOLDS_MAX = 16384; // a longer side than this many CSS px is more than a browser holds in one piece (Firefox: 800 MB for 20,000 by 10,000)
const NO_FRAME_MS = 50; // a tab that is not on screen gets no frames: the next try is then this long away
/** A logo is read at this many pixels along its longer side; one with a picture that shows no trace there, once more at the second. */
const READ_EDGES = [240, 1024];
const CLEAR_DIFFERENCE = 8; // two pictures in a logo that cover each other are told apart by color, and fewer levels of 255 than this are not enough to go by

const isDrawing = (url) => /^data:image\/svg/i.test(url);

export const loadPicture = (url) =>
	new Promise((resolve, reject) => {
		const onerror = () => reject(new Error('the picture could not be read'));
		const img = Object.assign(new Image(), { onload: () => resolve(img), onerror });
		img.src = url;
	});

const drop = (img) => img?.removeAttribute('src') ?? null; // its decoded copy is let go now, not when garbage is next collected

/**
 * SVG text as a `data:` URL. Not a `blob:` one: a blob: image taints the canvas (foreignObject content is cross-origin to it), and from a file://
 * page it is cross-origin outright. The browser writes the base64: a slide's SVG is megabytes, and encoding it in script cost more than drawing it.
 */
export const svgUrl = (svg) =>
	new Promise((resolve, reject) => {
		const r = Object.assign(new FileReader(), { onload: () => resolve(r.result), onerror: () => reject(r.error) });
		r.readAsDataURL(new Blob([svg], { type: 'image/svg+xml' }));
	});

const isBase64 = (url) => /;\s*base64\s*$/i.test(url.slice(0, url.indexOf(',')));
const unescaped = (body) => body.replace(/%([0-9a-f]{2})/gi, (_m, h) => String.fromCharCode(Number.parseInt(h, 16)));
/** What a `data:` drawing says, a letter for each byte when it is base64: enough to look for something in it. A `#name` after it picks a view of it and is not part of it. */
function lettersOf(url) {
	const [body] = url.slice(url.indexOf(',') + 1).split('#', 1);
	if (isBase64(url)) return atob(unescaped(body));
	try {
		return decodeURIComponent(body);
	} catch {
		return body; // a stray % in an unencoded drawing
	}
}

export function drawingText(url) {
	const letters = lettersOf(url);
	if (!isBase64(url)) return letters;
	const bytes = new Uint8Array(letters.length); // filled by hand: `Uint8Array.from` took ten times as long on a few megabytes
	for (let i = 0; i < letters.length; i++) bytes[i] = letters.charCodeAt(i);
	return new TextDecoder().decode(bytes);
}

/** The first letters of a drawing. They are cut anywhere, so what is left of a letter at the end is dropped. */
function startOf(url) {
	const from = url.indexOf(',') + 1;
	const text = unescaped(url.slice(from, from + 65_536).split('#', 1)[0]);
	if (!isBase64(url)) return text;
	const letters = text.replace(/[^a-z\d+/=]/gi, ''); // it may be written in lines
	return atob(letters.slice(0, letters.length - (letters.length % 4)));
}

/** Does this drawing say it is larger than a browser holds? By its first tag: opened to be measured and closed again, Firefox drew it anew for each slide, a second every time. */
function saysTooLarge(url) {
	const [head, ...more] = startOf(url).split('<!--');
	const start = head + more.map((comment) => comment.slice(comment.indexOf('-->') + 3)).join('');
	const said = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	for (const [, side, size] of (/<(?:[\w.-]+:)?svg\s[^>]*/i.exec(start)?.[0] ?? '').matchAll(/\s(width|height)\s*=\s*["']([^"']*)/gi)) said.setAttribute(side.toLowerCase(), size);
	return [said.width, said.height].some(({ baseVal }) => {
		try {
			return baseVal.unitType !== SVGLength.SVG_LENGTHTYPE_PERCENTAGE && baseVal.value > HOLDS_MAX;
		} catch {
			return false; // `2em`: Chromium works such a size out only for a drawing in the page
		}
	});
}

// ── WHERE THE PICTURES ARE ───────────────────────────────────────────────────────────────────────────
// Read from the ELEMENTS, never from the slide's text: a code block that shows `<img src="data:…">` is words.

const PICTURE_ELEMENTS = new Set(['img', 'image', 'feimage', 'input']);
const PICTURE_ATTRIBUTES = ['src', 'srcset', 'href', 'xlink:href'];
/** The properties that are sure not to be a mask. A custom property (`--logo-mask: url(…)`) can end up as one. */
const PLAIN_PICTURE = /^(?:background|background-image|border-image|border-image-source|content|list-style|list-style-image)$/;
/** An address with something in it: `data:,` is a picture left empty on purpose. */
const isData = (v) => /^\s*data:[^,]*,\s*[^\s#]/i.test(v || '');

/**
 * Every `data:` address in a piece of CSS, in order. `picture` is false for a font, and for an address outside a declaration. `dataOf`: the bytes that will
 * stand in for an address, so a page's sheet is read once, before its fonts are written into it, and not again for every slide.
 */
export function cssPictures(css, dataOf = (address) => address) {
	const out = [];
	for (const { from, to, value, fontFace, decl, inFunction } of cssUrlSpans(css)) {
		const url = dataOf(value);
		// Inside a function (an `image-set(…)` has densities of its own), or in a custom property that can end up in one, another `image-set(…)` is not allowed.
		if (isData(url)) out.push({ url: url.trim(), from, to, set: inFunction || decl.startsWith('--'), picture: !fontFace && !!decl, plain: PLAIN_PICTURE.test(decl) });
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
	const inCss = (css) => rewriteCss(css, (address) => ((url) => url && { url })(change(address)));
	if (el.localName === 'style') el.textContent = inCss(el.textContent);
	else if (el.hasAttribute('style')) el.setAttribute('style', inCss(el.getAttribute('style')));
	for (const { attr, url } of attributePictures(el)) {
		const to = change(url);
		if (to) el.setAttribute(attr, el.getAttribute(attr).trim().replace(url, () => to));
	}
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
const HELD = new Map();
/** What `made` has under `key`, made now if it has none. It keeps the last 64. */
function remembered(made, key, make) {
	if (!made.has(key)) made.set(key, make());
	if (made.size > 64) made.delete(made.keys().next().value);
	return made.get(key);
}
const FAINT = 8; // a picture no part of which is more solid than this (3%) is not checked: its witness could round to nothing, and a hole there cannot be seen
/**
 * A short name for a picture's bytes: its length and a 64-bit hash of ALL of it. Never the address itself: the memo would hold
 * megabytes of base64 after the export. Never a sample of it: two logos around one photo differ in a few letters, and one was drawn for the other.
 */
export function keyOf(url) {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < url.length; i++) {
		const x = url.charCodeAt(i);
		a = Math.imul(a ^ x, 2654435761);
		b = Math.imul(b ^ x, 1597334677) ^ (b >>> 15);
	}
	return [url.length, a, b].map((n) => (n >>> 0).toString(36)).join('.');
}

// A bitmap's size and one pixel of it that has ink, or no pixel for one that is all but clear (there is nothing to miss). Read once per picture.
function factsOf(url) {
	const key = keyOf(url);
	const facts = remembered(FACTS, key, () => readFacts(url));
	facts.catch(() => FACTS.delete(key));
	return facts;
}

/** A host that has just drawn this picture says what it is, so it is not decoded again to find out. `at`: a pixel of it that has ink. */
export const knowPicture = (url, facts) => remembered(FACTS, keyOf(url), async () => facts);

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

/** An address safe inside an attribute and inside `url('…')`: a picture written out by hand can hold quotes or control characters, and they would end either. */
export const inMarkup = (url) => url.replace(/[\t\n\r]/g, '').replace(/[\p{Cc}\s"'()<>\\]/gu, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).replaceAll('&', '&amp;');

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

/** What checking a drawing costs (`HELD_BUDGET`): one copy of it for each picture in it, and one more. Nothing when it holds none. */
function costOf(url) {
	if (url.length * 2 > HELD_BUDGET) return url.length * 2; // too much even with one picture, and reading the text of 15 MB takes a third of a second
	const photos = lettersOf(url).match(/data:/gi)?.length ?? 0;
	return photos && url.length * (photos + 1);
}

const svgText = (root) => new XMLSerializer().serializeToString(root);
const asUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** An empty drawing that takes the room this picture takes, so nothing around it moves (`clear`), and whether the picture can be read at all. */
async function clearOf(url) {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	const size = async () => {
		if (!isDrawing(url)) return factsOf(url).then(({ w, h }) => ({ width: w, height: h, viewBox: `0 0 ${w} ${h}` })); // read for its own witness too, so it is decoded once
		drop(await loadPicture(url));
		const own = new DOMParser().parseFromString(drawingText(url), 'image/svg+xml').documentElement;
		return Object.fromEntries(['width', 'height', 'viewBox', 'preserveAspectRatio'].filter((a) => own.hasAttribute(a)).map((a) => [a, own.getAttribute(a)]));
	};
	const room = await size().catch(() => null);
	for (const [name, value] of Object.entries(room ?? {})) svg.setAttribute(name, value);
	return { clear: asUrl(svgText(svg)), broken: !room };
}

/** Every picture a drawing holds, at any depth, with what `clearOf` says of it. */
async function picturesHeld(root, held = new Map()) {
	for (const { url, picture } of picturesUnder(root)) {
		if (!picture || held.has(url)) continue;
		held.set(url, await clearOf(url));
		const inner = holdingRoot(url);
		if (inner) await picturesHeld(inner, held);
	}
	return held;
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

async function pixelsOf(root, { w, h }, density) {
	const copy = root.cloneNode(true);
	copy.setAttribute('width', w);
	copy.setAttribute('height', h);
	const { canvas, missing, unsure } = await drawWhole(svgText(copy), picturesUnder(copy), Math.ceil(w), Math.ceil(h), density, (img, H) => {
		const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * density)), height: Math.max(1, Math.round(h * density)) });
		canvas.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, Math.ceil(w) * density, H * density);
		return canvas;
	});
	if (missing.length || unsure) throw new Error('not every picture inside this drawing was seen');
	const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
	canvas.width = 0;
	return pixels;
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
		const p = i / 4; // its neighbors count too: a pixel on an edge is another color when the logo is drawn at another size
		const x = p % width;
		const y = (p - x) / width;
		const beside = [x && i - 4, x < width - 1 && i + 4, y && i - width * 4, y < height - 1 && i + width * 4].filter((n) => n !== false && n !== 0);
		const by = Math.min(own, own / 4 + Math.min(...beside.map((n) => apart(data, n, less.data, n, alpha))));
		if (!best[kind] || by > best[kind].by) best[kind] = { by, x, y, full: [...data.slice(i, i + 4)], less: [...less.data.slice(i, i + 4)], alone: kind === 'alone' };
	}
	return best.alone || (best.shared?.by >= CLEAR_DIFFERENCE ? best.shared : null);
}

// Stands in for a picture that cannot be read, to see whether the drawing shows it: filled, whatever its place.
const FILLED = asUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><rect width="1" height="1"/></svg>');

/**
 * For every picture a drawing holds, the pixels that tell it has arrived: `ink` where the drawing is shown, `mask` where it is a mask. And the twin.
 * `broken`: one that shows cannot be read. `ms`: how long this device took. Rejects when the drawing cannot be read as the slide would show it.
 */
async function readHeld(url) {
	const start = performance.now();
	if (url.includes('#')) throw new Error('it shows one view of itself, not all of it');
	if (saysTooLarge(url)) throw new Error('browsers do not draw one this large as it is');
	const root = holdingRoot(url);
	const held = await picturesHeld(root);
	const img = await loadPicture(url);
	const [w, h] = [img.naturalWidth || 300, img.naturalHeight || 150];
	drop(img);
	const none = emptied(root, (u) => held.get(u)?.clear);
	/** The drawing with `one` picture changed, and those that cannot be read empty. */
	const having = (one, to) => emptied(root, (u) => (u === one ? to : held.get(u)?.broken ? held.get(u).clear : null));
	const readable = [...held.keys()].filter((u) => !held.get(u).broken);
	let open = readable;
	let broken = false;
	const told = [];
	for (const edge of READ_EDGES) {
		const density = edge / Math.max(w, h);
		const read = (r) => pixelsOf(r, { w, h }, density);
		const bare = await read(none);
		if (edge === READ_EDGES[0]) for (const [u, { broken: bad }] of held) if (bad) broken ||= !!tellingPixel(await read(having(u, FILLED)), bare, bare, false);
		if (broken || !open.length) break;
		const full = await read(having());
		const still = [];
		for (const one of open) {
			const less = readable.length === 1 ? bare : await read(having(one, held.get(one).clear));
			const [ink, mask] = [false, true].map((alpha) => tellingPixel(full, less, bare, alpha));
			if (ink) told.push({ ink, mask, density });
			else still.push(one);
		}
		open = still;
	}
	return { w, h, told, broken, twin: asUrl(svgText(none)), ms: performance.now() - start };
}

/** Has the picture arrived? `at`: the cell that shows the logo; `twin`: the one that shows its twin. */
export function arrived(data, at, twin, { full, less, alone }, alpha) {
	const toFull = apart(data, at, full, 0, alpha);
	if (!alone) return toFull < apart(data, at, less, 0, alpha);
	const toTwin = apart(data, at, data, twin, alpha);
	return toTwin > 0 && toFull <= Math.max(CLEAR_DIFFERENCE, toTwin / 2); // another pixel than the twin's, and the picture's
}

const cellOf = (src, box, alpha) => (alpha ? `<div style="${box};background:#000;-webkit-mask:url('${src}') 0 0/100% 100%;mask:url('${src}') 0 0/100% 100%"></div>` : `<img src="${src}" style="${box}"/>`);

/**
 * WHAT TO LOOK FOR ON A SLIDE. A witness is `{ url, key, cells, there }`: its cells' markup, one CSS pixel each, and whether the picture is in them, asked with the strip's
 * pixels and where its first cell is. `held`: for one read from a drawing, the ms that took. `broken`: pictures that cannot be read. `unsure`: the drawings it cannot tell of.
 */
async function witnessesOf(pictures, scale) {
	const found = { witnesses: [], broken: [] };
	const k = Math.max(2, scale); // WebKit's decode serves draws up to the size it was made for, so a witness is drawn at least as large as the slide draws the bitmap
	for (const [url, { mask, drawn }] of bitmapsOf(pictures)) {
		const facts = await factsOf(url).catch(() => null);
		if (!facts && drawn) found.broken.push(url);
		if (!facts?.at) continue;
		const box = `position:absolute;left:${-facts.at[0] * k}px;top:${-facts.at[1] * k}px;width:${facts.w * k}px;height:${facts.h * k}px;max-width:none`;
		const cells = (mask ? [false, true] : [false]).map((alpha) => cellOf(inMarkup(url), box, alpha));
		found.witnesses.push({ url, key: keyOf(url), cells, there: (data, at) => cells.every((_c, i) => data[at + i * 4 + 3]) });
	}
	const logos = new Map();
	for (const p of pictures) if (p.picture && isDrawing(p.url)) logos.set(p.url, [...(logos.get(p.url) || []), p]);
	let left = HELD_BUDGET;
	const look = async ([url, uses]) => {
		const cost = costOf(url);
		if (!cost) return;
		left -= cost;
		if (left < 0) throw new Error('more than one slide may cost');
		const key = keyOf(url);
		const held = await remembered(HELD, key, () => readHeld(url)); // a logo in every slide's header is one read
		if (held.broken && uses.some((p) => !p.sheet)) found.broken.push(url);
		else found.witnesses.push(...heldWitnesses(url, key, held, uses.some((p) => !p.plain)));
	};
	const asked = [...logos].sort(([a], [b]) => a.length - b.length);
	const looked = await Promise.allSettled(asked.map(look));
	return { ...found, unsure: asked.filter((_x, i) => looked[i].status === 'rejected').map(([url]) => url) };
}

/** The witnesses of the pictures inside one logo. `mask`: a use of it may be a mask. */
function heldWitnesses(url, key, { w, h, told, twin, ms }, mask) {
	const both = [url, twin].map(inMarkup);
	return told
		.flatMap((at) => [[at.ink, false, at.density], ...(mask && at.mask ? [[at.mask, true, at.density]] : [])])
		.map(([pixel, alpha, density], i) => {
			// At the size it was read at: a hairline falls elsewhere at another size.
			const box = `position:absolute;left:${-pixel.x}px;top:${-pixel.y}px;width:${w}px;height:${h}px;transform:scale(${density});transform-origin:0 0;max-width:none`;
			return { url, key: `${key}.${i}`, held: ms, cells: both.map((src) => cellOf(src, box, alpha)), there: (data, at) => arrived(data, at, at + 4, pixel, alpha) };
		});
}

const STRIP = 8; // every common scale (1, 1.5, 2, a 0.375 thumbnail) makes this many CSS pixels a whole number of device pixels
/** The strip's height in CSS pixels: whole device pixels at every scale. A fraction moved a small shot's text by a pixel in Firefox and WebKit. */
export function stripHeight(scale, rows = 1) {
	const least = Math.ceil(rows / STRIP) * STRIP;
	for (let n = least; n < least + 100; n++) if (Math.abs(n * scale - Math.round(n * scale)) < 1e-6) return n;
	return least;
}

/**
 * SVG content with the strip under it, as one image, and `check()`: the witnesses not there yet. Each cell is one CSS pixel; `across` of them sit in a row. When the
 * image does not load with its strip (`blind`), it is loaded without: a slide is never lost to its own check.
 */
async function stage(content, witnesses, w, h, scale) {
	const cells = witnesses.flatMap((x) => x.cells);
	const across = Math.max(1, Math.floor(w));
	const rows = Math.ceil(cells.length / across);
	const open = async (H, strip) => loadPicture(await svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${H}">${content}${strip}</svg>`));
	const blind = async (failed) => ({ img: await open(h, ''), H: h, check: () => [], blind: failed });
	if (!rows) return blind(false);
	const H = h + stripHeight(scale, rows);
	const strip = `<foreignObject x="0" y="${h}" width="${w}" height="${rows}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;height:${rows}px;overflow:hidden">${cells.map((c, i) => `<div style="position:absolute;left:${i % across}px;top:${Math.floor(i / across)}px;width:1px;height:1px;overflow:hidden">${c}</div>`).join('')}</div></foreignObject>`;
	const img = await open(H, strip).catch(() => null);
	if (!img) return blind(true);
	const g = Object.assign(document.createElement('canvas'), { width: across, height: rows }).getContext('2d', { willReadFrequently: true });
	const check = () => {
		g.clearRect(0, 0, across, rows);
		g.drawImage(img, 0, -h, w, H);
		const { data } = g.getImageData(0, 0, across, rows);
		let next = 0;
		return witnesses.filter((x) => {
			const at = next;
			next += x.cells.length * 4;
			return !x.there(data, at);
		});
	};
	return { img, H, check, blind: false };
}

export const nextFrame = () =>
	new Promise((resolve) => {
		requestAnimationFrame(resolve);
		setTimeout(resolve, NO_FRAME_MS);
	});

/**
 * Ask the strip on every frame until every picture is there, then paint, then ask once more: WebKit's paint can take a turn of its own
 * (`createImageBitmap`). Never paint before: WebKit keeps an SVG pattern as it was first painted, hole and all. `check()`: the pictures not there
 * yet. `doubt(missing)`: called once, after `DOUBT_MS`. `deadlineMs`: a number, or asked with the missing. At the deadline it is painted as it is.
 * @template T
 * @returns {Promise<{ canvas: T, missing: any[] }>}
 */
export async function untilWhole({ check, paint, deadlineMs = WHOLE_DEADLINE_MS, doubt = null, now = () => performance.now(), wait = nextFrame }) {
	const start = now();
	const limit = typeof deadlineMs === 'function' ? deadlineMs : () => deadlineMs;
	let ask = doubt;
	for (;;) {
		let missing = check();
		if (ask && missing.length && now() - start >= DOUBT_MS) {
			await ask(missing);
			ask = null;
			missing = check();
		}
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

/** What this export has learned of a witness, by its `key`: 'late', it used up a whole wait, or 'unseen', the check cannot see it. */
const LEARNED = new Map();
export const startPictureChecks = () => LEARNED.clear(); // an export starts: a picture that was late in the last one gets a whole wait again
const waitFor = (missing) => (missing.length && missing.every((x) => LEARNED.get(x.key) === 'late') ? KNOWN_LATE_MS : WHOLE_DEADLINE_MS);

/**
 * CAN THE CHECK SEE THESE AT ALL? A photo read from a logo by itself may never show in a cell (a style for the root of the file, a size no browser draws), and then
 * waiting for it says nothing. So each is looked for in an image of its own, for as long as this device could need. One not seen there is let go.
 */
async function seeable(missing) {
	const asked = missing.filter((x) => x.held);
	if (!asked.length) return;
	const alone = await stage('', asked, asked.length * 2, 1, 1);
	const { missing: unseen } = await untilWhole({ check: alone.check, paint: () => null, deadlineMs: Math.min(DOUBT_MS * 6, Math.max(DOUBT_MS, ...asked.map((x) => x.held * 2))) });
	for (const x of unseen) LEARNED.set(x.key, 'unseen');
	drop(alone.img);
}

const KEPT_MS = 2000;
let closing = 0;
let ready = []; // the logos of that slide the check cannot tell of, when the same slide is drawn again next: they are there
let kept = null; // the last slide's image: while it is open, Firefox need not read again the photos in a logo the next slide shares (12 of them: 2 s a slide)
function keepOpen(img, logos = []) {
	ready = logos;
	clearTimeout(closing);
	if (kept !== img) drop(kept);
	kept = img;
	if (img) closing = setTimeout(() => keepOpen(null), KEPT_MS);
}

/** A logo opened in the page, its photos with it. Null for one that cannot be read, or is more than the browser holds. */
async function openLogo(url) {
	try {
		if (saysTooLarge(url)) return null;
		const img = await loadPicture(url);
		return img.decode().then(() => img, () => img);
	} catch {
		return null;
	}
}

/**
 * Draw SVG content, whole: `content` is what goes inside the root `<svg>`, `w` by `h` CSS px, and `pictures` the pictures in it (`picturesUnder`). `scale`: device pixels per
 * CSS pixel. `paint(img, height)` draws `img`, which is `height` CSS px tall (the slide and the strip under it), on a canvas of the slide's own size.
 * `again`: the same slide is drawn next, at another size. Its image is kept until then, as it is on a slide with a logo the check cannot tell of (`keepOpen`): it costs memory, so no other slide does it.
 * @returns {Promise<{ canvas: HTMLCanvasElement, missing: string[], late: Set<string>, unsure: boolean }>}  `missing`: the pictures that are not there; `late`: those of
 *   them that can be read and did not come in time; `unsure`: there may be one more, and the check cannot tell
 */
export async function drawWhole(content, pictures, w, h, scale, paint, again = false) {
	const { witnesses, broken, unsure } = await witnessesOf(pictures, scale).catch(() => ({ witnesses: [], broken: [], unsure: pictures.filter((p) => isDrawing(p.url)).map((p) => p.url) }));
	// Open in the page while the slide is drawn, a logo has its photos ready and the slide's copy gets them. Firefox lost them all without (the decision record).
	const fresh = unsure.filter((url) => !ready.includes(url));
	const opened = await Promise.all(fresh.map(openLogo));
	const { img, H, check, blind } = await stage(content, witnesses, w, h, scale);
	if (opened.some(Boolean) || blind) {
		// What it cannot tell of is late like any other, and is there a frame or two after a first draw. A small one will do.
		const g = Object.assign(document.createElement('canvas'), { width: Math.ceil(w / 4), height: Math.ceil(H / 4) }).getContext('2d');
		g.drawImage(img, 0, 0, w / 4, H / 4);
		g.getImageData(0, 0, 1, 1); // so that it is drawn now
		await nextFrame();
		await nextFrame();
	}
	const { canvas, missing } = await untilWhole({
		check: () => check().filter((x) => LEARNED.get(x.key) !== 'unseen'),
		paint: () => paint(img, H),
		deadlineMs: waitFor,
		doubt: (still) => seeable(still).catch(() => {}),
	});
	opened.forEach(drop);
	keepOpen(again || unsure.length ? img : drop(img), again ? unsure : []);
	for (const { key } of missing) LEARNED.set(key, 'late');
	const late = new Set(missing.map((x) => x.url));
	return { canvas, missing: [...new Set([...broken, ...late])], late, unsure: !!unsure.length || blind || witnesses.some((x) => LEARNED.get(x.key) === 'unseen') };
}
