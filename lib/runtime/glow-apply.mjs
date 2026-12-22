// lib/runtime/glow-apply.mjs — puts a baked finish glow on a slide without the audience ever seeing it change.
//
// The bake (glow-bake.mjs, loaded on demand) draws each finish glow once per finish and color mix and leaves it in the
// shared store below. This file, small and always loaded, decides WHEN a slide shows it. A slide shows the baked glow
// from its first paint, or keeps the CSS glow until it is off screen: a picture swapped onto a visible slide flickers,
// and an audience notices (owner report, 2026-12-22; decision 2026-12-21-finish-banding §9).
//
// - The STORE lives on the top window (or the window that opened a Stage popup), so the editor preview, Present and
//   Stage share one set of pictures, kept as blob URLs (short strings, one copy of the bytes).
// - A picture is used in a document only once that document has DECODED it: an undecoded picture can paint blank for a
//   frame.
// - A backdrop the runtime created in this pass has not been painted yet, so it may take the picture now. One that was
//   already on screen waits until an IntersectionObserver says it left view.

/** The shared store: `{ tier, pics: Map<key, { glow, edge }>, host }`, or null where no window can hold it. */
export function glowStore(win) {
	let host = null;
	try {
		host = win.top;
		const opener = host.opener;
		// A Stage popup shares the Studio's pictures. Reading `opener.location.origin` throws for a cross-origin opener.
		if (opener && opener !== host && opener.location.origin === win.location.origin) host = opener.top;
	} catch {
		host = host || win;
	}
	if (!host) return null;
	try {
		if (!host.__latticeGlowStore) {
			// Built from the host's own constructors: in Firefox an object a removed frame made reads as a dead object.
			const store = new host.Object();
			store.tier = '';
			store.pics = new host.Map();
			store.host = host;
			host.__latticeGlowStore = store;
		}
		return host.__latticeGlowStore;
	} catch {
		return null;
	}
}

/**
 * What a backdrop asks to have baked, as the browser computed it: `--fin-bake`, the accent (already `rgb(…)`), the ink
 * when the spec has a vignette, and the slide's aspect to one decimal, or '' for a backdrop that asks for nothing. The
 * bake files its pictures under this key, so the slide that asks can find them without parsing anything. A key names
 * only what draws the picture: an ink no layer uses, or an aspect a tone rail trims by 0.6%, would bake one finish twice.
 */
export function glowKey(bd, view) {
	const cs = view.getComputedStyle(bd);
	const spec = cs.getPropertyValue('--fin-bake').trim();
	if (!spec || spec === 'none') return '';
	const edge = spec.includes(';e ') || spec.startsWith('"e ');
	// The layout size, not the on-screen box: a slide scaled into a frame measures a little differently each time.
	const w = bd.offsetWidth;
	const h = bd.offsetHeight;
	const aspect = w > 0 && h > 0 ? (w / h).toFixed(1) : '1.8';
	return `${spec}|${cs.getPropertyValue('--fin-bake-accent').trim()}|${edge ? cs.getPropertyValue('--fin-bake-ink').trim() : ''}|${aspect}`;
}

// Per document: which picture URLs are decoded here, the decoding images (kept so the decoded bitmap stays alive), the
// backdrops already painted, the backdrops waiting to leave view (and the glow each waits to take: a key, or '' for the
// CSS glow), and the observer that watches them.
function local(win) {
	if (!win.__latticeGlowLocal) {
		win.__latticeGlowLocal = { decoded: new Set(), images: new Map(), painted: new WeakSet(), waiting: new Map(), observer: null };
	}
	return win.__latticeGlowLocal;
}

function decode(win, url, done) {
	const here = local(win);
	if (!url || here.decoded.has(url) || here.images.has(url)) return;
	const img = new win.Image();
	img.src = url;
	here.images.set(url, img);
	img
		.decode()
		.then(() => {
			if (!here.images.has(url)) return; // pruned while it decoded
			here.decoded.add(url);
			done();
		})
		.catch(() => here.images.delete(url));
}

/** Show a baked glow on a backdrop: base.finish.css § GLOW BAKE swaps it into the wash and edge slots on screen only. */
export function showBaked(bd, key, pic) {
	bd.style.setProperty('--fin-wash-baked', `url("${pic.glow}")`);
	if (pic.edge) {
		bd.style.setProperty('--fin-edge-baked', `url("${pic.edge}")`);
		bd.setAttribute('data-glow-baked-edge', '');
	} else {
		bd.style.removeProperty('--fin-edge-baked');
		bd.removeAttribute('data-glow-baked-edge');
	}
	bd.setAttribute('data-glow-baked', key);
}

function showCss(bd) {
	for (const p of ['--fin-wash-baked', '--fin-edge-baked']) bd.style.removeProperty(p);
	bd.removeAttribute('data-glow-baked');
	bd.removeAttribute('data-glow-baked-edge');
}

function onScreen(bd, win) {
	if (typeof bd.checkVisibility === 'function' && !bd.checkVisibility()) return false;
	const r = bd.getBoundingClientRect();
	return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < win.innerHeight && r.left < win.innerWidth;
}

// Hold a backdrop on screen at its current glow until it leaves view, then give it `key` ('' = the CSS glow). The
// observer's answer is final: it measures against the top-level viewport, so a frame scrolled out of its parent's view is
// off screen even where this frame's own viewport says otherwise, and a second check here would watch it again forever.
function watch(win, bd, key) {
	const here = local(win);
	if (here.waiting.get(bd) === key) return;
	here.waiting.set(bd, key);
	if (!here.observer && typeof win.IntersectionObserver === 'function') {
		here.observer = new win.IntersectionObserver((entries) => {
			for (const e of entries) {
				if (e.isIntersecting) continue;
				here.observer.unobserve(e.target);
				release(win, e.target);
			}
		});
	}
	here.observer?.observe(bd);
}

function release(win, bd) {
	const here = local(win);
	const key = here.waiting.get(bd);
	here.waiting.delete(bd);
	if (key === undefined || !bd.isConnected) return;
	if (!key) return showCss(bd);
	const pic = glowStore(win)?.pics.get(key);
	if (pic && here.decoded.has(pic.glow) && (!pic.edge || here.decoded.has(pic.edge))) showBaked(bd, key, pic);
}

/**
 * Give every finish backdrop on the page the baked glow it asks for, where that cannot be seen to change: a backdrop
 * this pass is the first to meet (not painted yet), or one off screen. The runtime calls this right after it creates
 * backdrops, in the same task, and the bake calls it when a picture is ready. Returns the keys that have no picture yet.
 *
 * "First met by a pass" stands for "not painted yet" because the runtime runs a pass in the same task as every backdrop it
 * creates, and the Studio's hosts swap a slide in and run the runtime before the next paint (`data-lattice-swap`). A
 * writer that inserted finish backdrops and let them paint before any pass would see them change once.
 * @param {Document} doc
 * @returns {Set<string>}
 */
export function applyReadyGlows(doc) {
	const win = doc.defaultView;
	const missing = new Set();
	const store = win && glowStore(win);
	if (!store) return missing;
	const here = local(win);
	const again = () => applyReadyGlows(doc);
	const held = inheritedHolds(doc, here);
	for (const bd of doc.querySelectorAll('section.finish > .backdrop')) {
		const fresh = !here.painted.has(bd);
		here.painted.add(bd);
		const key = glowKey(bd, win);
		const pic = key ? store.pics.get(key) : null;
		if (pic) touch(store, key, pic);
		if (key && bd.getAttribute('data-glow-baked') === key) continue;
		// A slide edited in place replaces its backdrop; the new one keeps what the old one was holding on screen.
		const unseen = fresh && !(held.has(key) && onScreen(bd, win));
		if (pic) settle(win, here, bd, key, pic, unseen, again);
		else {
			if (key) missing.add(key);
			toCss(win, bd, unseen);
		}
	}
	warmAndPrune(win, store, doc, again);
	return missing;
}

// A slide that stopped asking (or asks for a picture not drawn yet) goes back to the CSS glow, only where unseen.
function toCss(win, bd, unseen) {
	if (!bd.hasAttribute('data-glow-baked')) return;
	if (unseen || !onScreen(bd, win)) showCss(bd);
	else watch(win, bd, '');
}

// Backdrops that were holding on screen and are gone, when the page was swapped IN PLACE (an edit of the slide being
// shown, `data-lattice-swap="in-place"`): the keys they held, so their replacements hold too. A step to another slide is
// a new slide, and may show its picture at once.
function inheritedHolds(doc, here) {
	const held = new Set();
	const inPlace = Boolean(doc.querySelector('[data-lattice-swap="in-place"]'));
	for (const [bd, key] of here.waiting) {
		if (bd.isConnected) continue;
		here.waiting.delete(bd);
		here.observer?.unobserve(bd);
		if (inPlace && key) held.add(key);
	}
	return held;
}

// The store forgets its least recently used picture first: every pass that meets a picture moves it to the back.
function touch(store, key, pic) {
	store.pics.delete(key);
	store.pics.set(key, pic);
}

// One backdrop with a picture in the store: decode it here first, then show it where the change cannot be seen, or hold
// it until it leaves view.
function settle(win, here, bd, key, pic, unseen, again) {
	if (!here.decoded.has(pic.glow) || (pic.edge && !here.decoded.has(pic.edge))) {
		decode(win, pic.glow, again);
		decode(win, pic.edge, again);
	} else if (unseen || !onScreen(bd, win)) showBaked(bd, key, pic);
	else watch(win, bd, key);
}

// Keep decoded in this document only what it can use: the pictures its slides ask for, and up to PREDECODE_CAP more
// drawn in the same colors, decoded ahead so that Present and the preview, which show one slide at a time in one
// document, find the next slide's picture ready at its first paint, whatever its finish. Anything else decoded here
// (an older color, a picture the store dropped) is let go: each full-HD picture holds about 8 MB.
const PREDECODE_CAP = 6;
// The pictures this page's slides show now or ask for (they differ while a slide holds on screen), and their colors.
function asked(win, store, doc) {
	const keep = new Set();
	const suffixes = new Set();
	for (const bd of doc.querySelectorAll('section.finish > .backdrop')) {
		for (const key of [bd.getAttribute('data-glow-baked'), glowKey(bd, win)]) {
			if (!key) continue;
			suffixes.add(colorsOf(key));
			const pic = store.pics.get(key);
			if (pic) for (const u of [pic.glow, pic.edge]) if (u) keep.add(u);
		}
	}
	return { keep, suffixes };
}
// A key's accent and aspect: what makes pictures belong to the same slides (the ink is in a key only with a vignette).
const colorsOf = (key) => {
	const [, accent, , aspect] = key.split('|');
	return `${accent}|${aspect}`;
};
function warmAndPrune(win, store, doc, again) {
	const here = local(win);
	const { keep, suffixes } = asked(win, store, doc);
	let warmed = 0;
	for (const [key, pic] of store.pics) {
		if (warmed >= PREDECODE_CAP) break;
		if (!suffixes.has(colorsOf(key))) continue;
		warmed++;
		for (const u of [pic.glow, pic.edge]) if (u) keep.add(u);
	}
	for (const url of [...here.images.keys()]) {
		if (keep.has(url)) continue;
		here.images.delete(url);
		here.decoded.delete(url);
	}
	for (const url of keep) decode(win, url, again);
}
