// lib/runtime/glow-apply.mjs — puts a baked finish glow on a slide without the audience ever seeing it change.
// Loaded on demand with the bake; the always-loaded half, which runs before a slide's first paint, is glow-first-paint.mjs.
//
// The bake (glow-bake.mjs, loaded on demand) draws each finish glow once per finish and color mix and leaves it in the
// shared store below. This file and glow-first-paint.mjs decide WHEN a slide shows it. A slide shows the baked glow
// from its first paint, or keeps the CSS glow until it is off screen: a picture swapped onto a visible slide flickers,
// and an audience notices (owner report, 2026-12-22; decision 2026-12-21-finish-banding §9).
//
// - The STORE lives on the top window (or the window that opened a Stage popup), so the editor preview, Present and
//   Stage share one set of pictures, kept as blob URLs (short strings, one copy of the bytes).
// - A picture is used in a document only once that document has DECODED it: an undecoded picture can paint blank for a
//   frame.
// - A finish layer the runtime created in this pass has not been painted yet, so it may take the picture now. One that was
//   already on screen waits until an IntersectionObserver says it left view.

import { decode, local as firstLocal, frameShown, glowKey, meet, showBaked, storeHost } from './glow-first-paint.mjs';

export { glowBakeAllowed, glowKey, showBaked } from './glow-first-paint.mjs';

/** The shared store (made here, on first use; glow-first-paint.mjs only reads it): `{ tier, pics: Map<key, { glow, edge }>, listeners, host }`, or null where no window can hold it. */
export function glowStore(win) {
	const host = storeHost(win);
	if (!host) return null;
	try {
		if (!host.__latticeGlowStore) {
			// Built from the host's own constructors: in Firefox an object a removed frame made reads as a dead object.
			const store = new host.Object();
			store.tier = '';
			store.pics = new host.Map();
			store.listeners = new host.Set();
			store.host = host;
			host.__latticeGlowStore = store;
		}
		return host.__latticeGlowStore;
	} catch {
		return null;
	}
}

// The page's state: glow-first-paint.mjs makes what the first paint needs; the rest is added here.
function local(win) {
	const here = firstLocal(win);
	here.waiting ||= new Map();
	return here;
}

/** Give a finish layer the CSS glow back: drop the baked picture `showBaked` set. The Studio's saved slide uses it on its copy, whose blob URLs would die with the page. */
export function showCss(bd) {
	for (const p of ['--fin-wash-baked', '--fin-edge-baked']) bd.style.removeProperty(p);
	bd.removeAttribute('data-glow-baked');
	bd.removeAttribute('data-glow-baked-edge');
}

function onScreen(bd, win) {
	if (typeof bd.checkVisibility === 'function' && !bd.checkVisibility()) return false;
	const r = bd.getBoundingClientRect();
	return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < win.innerHeight && r.left < win.innerWidth;
}

// Hold a finish layer on screen at its current glow until it leaves view, then give it `key` ('' = the CSS glow). The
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
 * Give every finish layer on the page the baked glow it asks for, where that cannot be seen to change: a finish layer
 * this pass is the first to meet (not painted yet), or one off screen. The runtime calls this right after it creates
 * finish layers, in the same task, and the bake calls it when a picture is ready. Returns the keys that have no picture yet.
 *
 * "Not painted yet" is measured, not assumed: a finish layer counts as painted from the first animation frame after a pass
 * met it (`meet`). The runtime runs a pass in the same task as every finish layer it creates, so in practice a slide takes
 * its picture before its first paint.
 * @param {Document} doc
 * @returns {Set<string>}
 */
export function applyReadyGlows(doc, inPlace = false) {
	const win = doc.defaultView;
	const missing = new Set();
	const store = win && glowStore(win);
	if (!store) return missing;
	const here = local(win);
	const again = () => applyReadyGlows(doc);
	here.onShown = again;
	listen(store, here, doc);
	const held = inheritedHolds(here, inPlace);
	for (const bd of doc.querySelectorAll('section.finish > .finish-layer')) {
		const fresh = meet(win, here, bd);
		const key = glowKey(bd, win);
		const pic = key ? store.pics.get(key) : null;
		if (pic) touch(store, key, pic);
		if (key && bd.getAttribute('data-glow-baked') === key) continue;
		const unseen = fresh && !holding(win, here, bd, key, held);
		if (pic) settle(win, here, bd, key, pic, unseen, again);
		else {
			if (key) missing.add(key);
			toCss(win, bd, unseen);
		}
	}
	warmAndPrune(win, store, doc, again);
	// A page the audience sees tells the hidden ones (the editor preview behind Present) to let go of what they warmed:
	// a hidden frame runs no rendering, so nothing else would tell it.
	if (frameShown(win)) tell(store, 'prune', here.listener);
	return missing;
}

// A slide edited in place replaces its finish layer; the new one keeps what the old one was holding on screen, through every
// later pass until it leaves view (a picture can finish decoding before the replacement's first frame).
function holding(win, here, bd, key, held) {
	if (held.has(key) && onScreen(bd, win)) here.holds.add(bd);
	return here.holds.has(bd);
}

// Hear about pictures another page adds (the editor preview drawing while Present shows, or the other way round): the
// store runs every listening page's pass when a picture arrives. A page that is gone answers false and is dropped
// (`announce`).
function listen(store, here, doc) {
	if (here.listening === store) return;
	here.listening = store;
	here.listener = (kind) => {
		const win = doc.defaultView;
		if (!win) return false;
		if (kind === 'prune') warmAndPrune(win, store, doc, () => applyReadyGlows(doc));
		else applyReadyGlows(doc);
		return true;
	};
	store.listeners.add(here.listener);
}

/** Run every page's pass after the store gained a picture; drop the pages that are gone (or dead objects in Firefox). */
export function announce(store) {
	tell(store, 'pictures', null);
}

function tell(store, kind, except) {
	for (const fn of [...store.listeners]) {
		if (fn === except) continue;
		try {
			if (fn(kind) === false) store.listeners.delete(fn);
		} catch {
			store.listeners.delete(fn);
		}
	}
}

// A slide that stopped asking (or asks for a picture not drawn yet) goes back to the CSS glow, only where unseen.
function toCss(win, bd, unseen) {
	if (!bd.hasAttribute('data-glow-baked')) return;
	if (unseen || !onScreen(bd, win)) showCss(bd);
	else watch(win, bd, '');
}

// Finish layers that were holding on screen and are gone, when the page was swapped IN PLACE (an edit of the slide being
// shown; the runtime passes the host's `data-lattice-swap="in-place"` stamp, read before a plugin pass clears it): the keys
// they held, so their replacements hold too. A step to another slide is a new slide, and may show its picture at once.
function inheritedHolds(here, inPlace) {
	const held = new Set();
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

// One finish layer with a picture in the store: decode it here first, then show it where the change cannot be seen, or hold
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
// document, find the next slide's picture ready at its first paint, whatever its finish. A page nobody sees warms nothing.
// Anything else decoded here (an older color, a picture the store dropped) is let go: each full-HD picture holds about 8 MB.
const PREDECODE_CAP = 6;
// The pictures this page's slides show now or ask for (they differ while a slide holds on screen), and their colors.
function asked(win, store, doc) {
	const keep = new Set();
	const suffixes = new Set();
	for (const bd of doc.querySelectorAll('section.finish > .finish-layer')) {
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
	// A page nobody sees keeps decoded only what its slides show or ask for.
	const cap = frameShown(win) ? PREDECODE_CAP : 0;
	for (const [key, pic] of store.pics) {
		if (warmed >= cap) break;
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
