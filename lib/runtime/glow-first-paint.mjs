// lib/runtime/glow-first-paint.mjs — the part of the glow bake that must run before a slide's first paint: note each
// finish layer the runtime creates, and give it its picture at once if that picture is drawn and decoded in this page.
// It also starts decoding the pictures already drawn, so a page shown soon after it is made (Present) has them in time.
// Everything else (holding a visible slide, warming, pruning, pages telling each other, drawing) is glow-apply.mjs and
// glow-bake.mjs, loaded on demand. Decision 2026-12-21-finish-banding §9.

/**
 * Whether this page bakes at all. Not on a lite device (`still`), not without live media, not on a screen at 2x or
 * sharper (the browser's own drawing is fine there, and phones and tablets are), and not on a machine reporting 2 GB of
 * memory or less: each unpacked picture holds about 8 MB. PURE.
 */
export function glowBakeAllowed({ live = null, dpr = 1, deviceMemory = 0 } = {}) {
	return live !== null && live !== 'still' && dpr < 2 && !(deviceMemory > 0 && deviceMemory <= 2);
}

/** The window that holds the shared store: a Stage popup's same-origin opener's top window, else this page's top window. */
export function storeHost(win) {
	let host = null;
	try {
		host = win.top;
		const opener = host.opener;
		// Reading `opener.location.origin` throws for a cross-origin opener; then the top window holds it.
		if (opener && opener !== host && opener.location.origin === win.location.origin) host = opener.top;
	} catch {
		host = host || win;
	}
	return host;
}

/** The shared store if one exists (glow-apply.mjs `glowStore` makes it). */
export function findStore(win) {
	try {
		return storeHost(win)?.__latticeGlowStore || null;
	} catch {
		return null;
	}
}

/**
 * What a finish layer asks to have baked, as the browser computed it: `--fin-bake`, the accent (already `rgb(…)`), the ink
 * when the spec has a vignette, and the slide's aspect to one decimal, or '' for a finish layer that asks for nothing. The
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
// finish layers already painted (and the ones met but not painted yet), the finish layers waiting to leave view (and the glow each waits to take: a key, or '' for the
// CSS glow), and the observer that watches them.
export function local(win) {
	if (!win.__latticeGlowLocal) {
		// Only what the first paint needs; glow-apply.mjs adds the rest.
		win.__latticeGlowLocal = { decoded: new Set(), images: new Map(), painted: new WeakSet(), unpainted: new Set(), holds: new WeakSet() };
	}
	return win.__latticeGlowLocal;
}

/** Show a baked glow on a finish layer: base.finish.css § GLOW BAKE swaps it into the wash and edge slots on screen only. */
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

// A finish layer counts as painted from the first animation frame after a pass met it: a frame's callbacks run right before
// that frame paints, and nothing runs between them and the paint, so a picture applied before then is on the slide's
// first paint, and one that lands later would be seen. (Erring early only costs a slide its grain until it is next
// drawn, never a visible change.)
export function meet(win, here, bd) {
	if (here.painted.has(bd)) return false;
	if (!here.unpainted.has(bd)) {
		here.unpainted.add(bd);
		if (!here.frameQueued) {
			here.frameQueued = true;
			const frame = win.requestAnimationFrame?.bind(win) || ((fn) => win.setTimeout(fn, 0));
			let hidden = !frameShown(win);
			const settle = () =>
				frame(() => {
					// A frame nobody can see (Present's frame before it is revealed, a closed preview) paints for no one: its
					// slides stay unpainted, so slide 1 of a Present can still take its picture while Present gets ready.
					if (!frameShown(win)) {
						hidden = true;
						return settle();
					}
					here.frameQueued = false;
					for (const b of here.unpainted) here.painted.add(b);
					here.unpainted.clear();
					// Shown at last: one pass warms the pictures a hidden page did not (Present's next slides).
					if (hidden) here.onShown?.();
				});
			settle();
		}
	}
	return true;
}

// Whether this page can be seen at all: its tab is visible and, in a frame, the frame element (and every ancestor) is laid
// out, visible and not fully transparent. A cross-origin parent cannot be asked; then it counts as shown.
export function frameShown(win) {
	try {
		if (win.document?.visibilityState === 'hidden') return false;
		const el = win.frameElement;
		return !el || typeof el.checkVisibility !== 'function' || el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
	} catch {
		return true;
	}
}

/**
 * Give each finish layer this pass is the first to meet its picture now, if the picture is drawn and decoded here: the
 * slide is born with the grain. A drawn picture not decoded here yet starts decoding. The runtime calls this in the same task that creates finish layers. Anything more is the
 * idle-time pass (glow-apply.mjs `applyReadyGlows`). Returns whether the bake should run: a finish layer asks for a
 * picture, or the page holds decoded ones to let go of.
 * @param {Document} doc
 */
export function applyAtFirstPaint(doc, inPlace = false) {
	const win = doc.defaultView;
	if (!win) return false; // a frame removed while a picture decoded
	const store = findStore(win);
	const here = local(win);
	let asks = false;
	for (const bd of doc.querySelectorAll('section.finish > .finish-layer')) asks = firstPaint(doc, win, here, store, bd, inPlace) || asks;
	// A page holding decoded pictures runs the bake's pass even when no slide asks: it lets them go.
	return asks || here.images.size > 0;
}

// One finish layer's first-paint pass; returns whether it asks for a picture.
function firstPaint(doc, win, here, store, bd, inPlace) {
	const fresh = meet(win, here, bd);
	// An edit in place (`inPlace`, the host's swap stamp) replaces the finish layer of the slide on screen. Once the bake has
	// run here, its pass in this same task knows what the old finish layer was holding and decides; before that, nothing here
	// was baked, so the replacement keeps the CSS glow until it leaves view.
	if (fresh && inPlace && !here.onShown) here.holds.add(bd);
	const key = glowKey(bd, win);
	if (!key) return false;
	const pic = store?.pics.get(key);
	if (!pic) return true;
	// Decode it now if it is not yet: Present shows its first slide about as soon as the bake file would take to arrive.
	// When it is ready, the bake's pass runs (`onShown`), or, before the bake is here, this one again.
	for (const url of [pic.glow, pic.edge]) decode(win, url, () => (here.onShown ? here.onShown() : applyAtFirstPaint(doc)));
	const ready = here.decoded.has(pic.glow) && (!pic.edge || here.decoded.has(pic.edge));
	if (fresh && !inPlace && !here.holds.has(bd) && ready && bd.getAttribute('data-glow-baked') !== key) showBaked(bd, key, pic);
	return true;
}

/**
 * Decode a picture in this page once, keeping the image so its bitmap stays alive; `done` runs when it is ready.
 */
export function decode(win, url, done) {
	const here = local(win);
	if (!url || here.decoded.has(url) || here.images.has(url)) return;
	const img = new win.Image();
	img.src = url;
	here.images.set(url, img);
	const ready = () => {
		if (!here.images.has(url)) return; // pruned while it decoded
		here.decoded.add(url);
		done();
	};
	// WebKit rejects decode() now and then when several pictures decode at once, though the picture loads; the image's
	// own load state settles it, and only a real load error drops the picture.
	img.decode().then(ready, () => {
		if (img.complete && img.naturalWidth > 0) return ready();
		img.onload = ready;
		img.onerror = () => here.images.delete(url);
	});
}
