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

/** How long one slide may wait for a bitmap that never arrives before it ships without it, and the caller hears its address. */
export const WHOLE_DEADLINE_MS = 8000;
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

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => (s.includes('&') ? s.replace(/&(amp|lt|gt|quot|apos);/g, (_m, n) => ENTITY[n]) : s);

/** The attribute whose value opens at the end of `before`: its name, and where in `before` it starts. */
function attributeBefore(before) {
	const head = before.slice(0, -1).trimEnd();
	if (!/["']$/.test(before) || !head.endsWith('=')) return null;
	const name = head.slice(0, -1).trimEnd().split(/\s/).pop();
	return { name: name.toLowerCase(), start: before.lastIndexOf(name, head.length - 1) };
}

/** Is `at` inside an `image-set(…)` that is still open? */
function inImageSet(text, at) {
	const before = text.slice(Math.max(0, at - 200), at).toLowerCase();
	const open = before.lastIndexOf('image-set(');
	return open >= 0 && !/[;{}]/.test(before.slice(open));
}

/**
 * Every `data:` picture in a piece of SVG text, in order: where its address sits (`from` to `to`), what it is (`url`, entities read), and how it is
 * written: in `url(…)` or in an attribute (`attr` is its name). `fn` is
 * where that `url(` or attribute begins, and `end` where the `url(…)` closes. An address runs to the mark
 * that opened it, so a drawing written out with spaces and quotes of its own is one address, not the first piece of it.
 */
export function dataPictures(text) {
	const out = [];
	for (let at = text.indexOf('data:image/'); at >= 0; at = text.indexOf('data:image/', at)) {
		const before = text.slice(Math.max(0, at - 40), at);
		const css = before.match(/url\(\s*("|'|&quot;|&apos;)?$/i);
		const attr = css ? null : attributeBefore(before);
		const close = css ? css[1] || ')' : attr ? before.at(-1) : null;
		let to = close ? text.indexOf(close, at) : -1;
		if (to < 0) {
			at += 11; // words that only look like an address
			continue;
		}
		// In a `srcset` the address ends at the space before its density.
		if (attr?.name === 'srcset') to = Math.min(to, at + text.slice(at, to).search(/\s|$/));
		const end = css ? text.indexOf(')', to) + 1 : to;
		out.push({ url: plain(text.slice(at, to)).trim(), from: at, to, ...(css ? { fn: at - css[0].length, end, quote: css[1] || '' } : { attr: attr.name, fn: at - before.length + attr.start, end }) });
		at = Math.max(end, to);
	}
	return out;
}

/** Is this address in a style sheet? A sheet names pictures the slide may never draw, so one that fails there is no hole in the slide. */
const inSheet = (text, at) => text.lastIndexOf('<style', at) > text.lastIndexOf('</style', at);

/** Does a drawing hold anything of its own: a picture, another drawing, a font? */
export const holdsMore = (text) => /data:(?:image|font|application)\//i.test(text);

// ── WITNESSES ─────────────────────────────────────────────────────────────────────────────────────────

const FACTS = new Map();
const FACTS_MAX = 64;
/** A short name for a picture's bytes. Never the address itself: the memo would hold megabytes of base64 after the export. */
function keyOf(url) {
	let key = `${url.length}:`;
	for (let i = 1; i < 97; i++) key += url[Math.floor((url.length * i) / 97)];
	return key + url.slice(-32);
}

/** A bitmap's size and one pixel of it that has ink, or null for one that is all clear (there is nothing to miss). Read once per picture. */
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
		let faint = null;
		for (const row of rows) {
			const y = row * strip.height;
			g.clearRect(0, 0, w, strip.height);
			g.drawImage(img, 0, -y);
			const { data } = g.getImageData(0, 0, w, Math.min(strip.height, h - y));
			for (let i = 3; i < data.length; i += 4) {
				if (!data[i] || (faint && data[i] < 128)) continue;
				const p = (i - 3) / 4;
				const at = [p % w, y + Math.floor(p / w)];
				if (data[i] >= 128) return { w, h, at };
				faint = at;
			}
		}
		return { w, h, at: faint };
	} finally {
		drop(img);
	}
}

/** An address safe inside an attribute and inside `url('…')`: a picture written out by hand can hold quotes, and they would end either. */
const inMarkup = (url) => url.replace(/[\s"'()<>\\]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).replaceAll('&', '&amp;');

/** The strip's markup, and the bitmaps it stands for. Each witness is one CSS pixel; `across` of them sit in each of the strip's `rows`. */
async function witnessesOf(content, w, h, scale) {
	const uses = new Map();
	for (const p of dataPictures(content)) {
		if (isDrawing(p.url)) continue;
		// Only an <img> and a plain background are sure not to be a mask: a custom property (`--logo-mask: url(…)`) can end up as one.
		const picture = !!p.attr || /(?:^|[;{"\s])background(?:-image)?\s*:\s*(?:image-set\()?$/i.test(content.slice(Math.max(0, p.fn - 40), p.fn));
		const use = uses.get(p.url) || { mask: false, drawn: false };
		use.mask ||= !picture;
		use.drawn ||= !inSheet(content, p.from);
		uses.set(p.url, use);
	}
	const witnesses = [];
	const cells = [];
	// WebKit's decode serves draws up to the size it was made for, so a witness is drawn at least as large as the slide draws the bitmap.
	const k = Math.max(2, scale);
	for (const [url, { mask, drawn }] of uses) {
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

/** The strip's height in CSS pixels: whole device pixels at every scale. A fraction moved a small shot's text by a pixel in Firefox and WebKit. */
export function stripHeight(scale, rows = 1) {
	for (let n = rows; n < rows + 100; n++) if (Math.abs(n * scale - Math.round(n * scale)) < 1e-6) return n;
	return rows;
}

/**
 * Draw until whole. `check()` answers the bitmaps not there yet; `paint()` draws the slide. The check runs before AND after: WebKit's paint can take a
 * turn of its own (`createImageBitmap`), and a bitmap that lands in that turn is in the strip but not in the slide.
 * @template T
 * @param {{ check: () => string[], paint: () => T | Promise<T>, deadlineMs?: number, now?: () => number, wait?: (ms: number) => Promise<void> }} o
 * @returns {Promise<{ canvas: T, missing: string[] }>}
 */
export async function untilWhole({ check, paint, deadlineMs = WHOLE_DEADLINE_MS, now = () => performance.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
	const end = now() + deadlineMs;
	let canvas;
	for (;;) {
		const before = check();
		if (canvas?.width) canvas.width = 0; // a try that was not whole: about 15 MB, given back before the next one
		canvas = await paint();
		const missing = check();
		if ((!before.length && !missing.length) || now() >= end) return { canvas, missing };
		await wait(REDRAW_MS);
	}
}

/**
 * Draw SVG content that is one level deep, whole.
 * @param {string} content  what goes inside the root `<svg>`
 * @param {number} w @param {number} h  its size in CSS px
 * @param {number[]} scales  device pixels per CSS pixel, one shot each
 * @param {(img: HTMLImageElement, height: number, scale: number) => HTMLCanvasElement | Promise<HTMLCanvasElement>} paint
 *   draws `img`, which is `height` CSS px tall (the slide and the strip under it), on a canvas of the slide's own size
 * @returns {Promise<{ canvases: HTMLCanvasElement[], missing: string[] }>}  `missing`: the bitmaps that never arrived
 */
export async function drawWhole(content, w, h, scales, paint) {
	const { witnesses, across, rows, strip } = await witnessesOf(content, w, h, Math.max(...scales));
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
		const drawn = await untilWhole({ check, paint: () => paint(img, H, scale) });
		canvases.push(drawn.canvas);
		for (const url of drawn.missing) missing.add(url);
		drop(img);
	}
	return { canvases, missing: [...missing] };
}

// ── ONE LEVEL ─────────────────────────────────────────────────────────────────────────────────────────

/** Rewrite the pictures of an SVG's text: `change(picture)` answers `{ url, density }`, or null to leave it. */
export function rewrite(text, pictures, change) {
	let out = '';
	let at = 0;
	let set = false; // in an `image-set(…)`, whose own densities stand
	let last = 0;
	for (const p of pictures) {
		const between = text.slice(last, p.fn);
		set = inImageSet(text, p.fn) || (set && !/[;{}]/.test(between));
		last = p.end;
		const to = change(p);
		if (!to) continue;
		// `density` keeps the size the drawing had by itself, wherever the slide asks for that (`auto`, `content`): the bitmap has more pixels than it.
		const css = !p.attr && !set;
		if (css) out += `${text.slice(at, p.fn)}image-set(url(${p.quote}${to.url}${p.quote}) ${to.density}x)`;
		else if (p.attr === 'src') out += `${text.slice(at, p.fn)}srcset=${text[p.from - 1]}${to.url} ${to.density}x`;
		else out += text.slice(at, p.from) + to.url;
		at = css ? p.end : p.to;
	}
	return out + text.slice(at);
}

/** A drawing that holds more, as a bitmap `density` times its own size. Rejects when it, or anything in it, cannot be drawn. */
async function flatten(url, density) {
	let text = drawingText(url);
	const held = dataPictures(text);
	const flat = new Map();
	for (const { url: inner } of held) {
		if (flat.has(inner)) continue;
		if (isDrawing(inner) && holdsMore(drawingText(inner))) flat.set(inner, await flatten(inner, density));
		else {
			drop(await loadPicture(inner)); // a picture that cannot be read leaves a hole nothing else would report
			flat.set(inner, null);
		}
	}
	text = rewrite(text, held, (p) => flat.get(p.url));
	const own = await loadPicture(url);
	const w = own.naturalWidth || 300;
	const h = own.naturalHeight || 150;
	drop(own);
	const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
	root.setAttribute('width', w);
	root.setAttribute('height', h);
	const k = Math.min(density, MAX_FLAT_EDGE / Math.max(w, h));
	const { canvases, missing } = await drawWhole(new XMLSerializer().serializeToString(root), w, h, [k], (img, H) => {
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(w * k));
		canvas.height = Math.max(1, Math.round(h * k));
		const g = canvas.getContext('2d');
		g.scale(canvas.width / w, canvas.height / h);
		g.drawImage(img, 0, 0, w, H);
		g.getImageData(0, 0, 1, 1); // WebKit records a drawing and runs it later; reading a pixel runs it now
		return canvas;
	});
	if (missing.length) throw new Error('a picture inside this drawing was never drawn');
	const png = canvases[0].toDataURL('image/png');
	canvases[0].width = 0;
	return { url: png, density: +k.toFixed(4) };
}

// A logo in every slide's header is flattened once, not once per slide.
const FLAT = new Map();
const FLAT_MAX = 6;
function flattened(url, density) {
	const key = `${density.toFixed(3)}:${keyOf(url)}`;
	let flat = FLAT.get(key);
	if (!flat) {
		flat = flatten(url, density);
		FLAT.set(key, flat);
		flat.catch(() => FLAT.delete(key));
		if (FLAT.size > FLAT_MAX) FLAT.delete(FLAT.keys().next().value);
	}
	return flat;
}

/**
 * The SVG content with every drawing that holds more made a bitmap, so nothing in it is two levels down.
 * @param {string} content
 * @param {(url: string) => number} densityOf  device pixels per pixel of the drawing's own size, at the largest use on the slide
 * @param {(url: string, err: unknown) => void} [onMissing]  a drawing that could not be made one: it stays as it was
 */
export async function oneLevel(content, densityOf, onMissing) {
	const pictures = dataPictures(content);
	const flat = new Map();
	for (const { url } of pictures) {
		if (flat.has(url)) continue;
		flat.set(url, null);
		if (!isDrawing(url)) continue;
		try {
			if (holdsMore(drawingText(url))) flat.set(url, await flattened(url, densityOf(url)));
		} catch (err) {
			if (pictures.some((p) => p.url === url && !inSheet(content, p.from))) onMissing?.(url, err);
		}
	}
	return rewrite(content, pictures, (p) => flat.get(p.url));
}
