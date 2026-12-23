// lib/runtime/glow-bake.mjs — the GLOW BAKE: a finish's faint full-bleed glow drawn once, already smoothed, as a small
// palette picture that every surface shows instead of the browser's own gradient.
//
// WHY. A glow that fades from a 9-15% accent to nothing spans only ~30 of a screen's 256 levels. A browser that does not
// dither its gradients (Firefox and Chrome on the owner's Windows laptop, both measured) draws it in flat steps 25-90 px
// wide: rings. A PDF viewer stretching the export's small photo of it draws 54 px steps, and the JPEG in a PPTX or ODP
// erases any smoothing (24 px). engineering/decisions/2026-12-21-finish-banding.md has the measurements.
//
// HOW. The glow's OPACITY is computed in floating point from the finish's own numbers (`--fin-bake`, written by
// lib/finishes/finish-generate.js from the same table its CSS comes from); its color is the slide's resolved accent
// (palette-blind: read off the page, never written here). A 2×2 ordered (Bayer) dither turns the fractional opacity into
// whole steps in a fine regular pattern the eye averages. One ink at ~80 opacities is a PALETTE PNG with transparency
// (lastra `encodeIndexedPng`), and the 2-pixel pattern compresses well. The vignette is a second picture of the same
// shape in the heading ink. Transparent, like the CSS layers, so whatever the slide paints underneath still shows.
//
// ONE PICTURE, EVERY SURFACE (HARD RULE #1): the live runtime calls `bakeGlows` today (lib/runtime/index.js); the export paths will call the same
// function before they photograph a slide (decision note §8), and this file moves down to lib/core when they do (it lives
// beside its one user until then: engineering/decisions/2026-10-11-codebase-structure.md).

import { encodeIndexedPng } from '@laticent/lastra';
import { announce, applyReadyGlows, glowStore } from './glow-apply.mjs';

// The runtime's first-paint hooks, re-exported so index.js finds them in this file and in glow-bake-lazy.mjs alike.
export { applyAtFirstPaint, glowBakeAllowed } from './glow-first-paint.mjs';

/** The picture's long edge in pixels: 1:1 on a 1080p screen; a viewer scaling it from 0.75× to 2× (4K) keeps most of the smoothing. */
export const BAKE_LONG_EDGE = 1920;

/**
 * The `--fin-bake` spec as numbers. `w rx ry x y pct end` is a bloom, top layer first: an ellipse `rx`% of the box wide
 * and `ry`% high, centered at `x`% `y`%, the accent at `pct`% fading to nothing at `end`% of its radius. `e rx ry x y from
 * pct` is the vignette: the heading ink rising from 0 at `from`% of its radius to `pct`% at the rim, and held past it. `none`, an
 * empty value or anything malformed answers null, so the CSS glow simply stays.
 * @param {string} text
 */
export function parseBakeSpec(text) {
	const t = String(text || '').trim().replace(/^["']|["']$/g, '');
	if (!t || t === 'none') return null;
	const blooms = [];
	let edge = null;
	for (const part of t.split(';')) {
		const [kind, ...rest] = part.trim().split(/\s+/);
		const n = rest.map(Number);
		if (n.some((v) => !Number.isFinite(v))) return null;
		if (kind === 'w' && n.length === 6) blooms.push({ rx: n[0], ry: n[1], x: n[2], y: n[3], pct: n[4], end: n[5] });
		else if (kind === 'e' && n.length === 6) edge = { rx: n[0], ry: n[1], x: n[2], y: n[3], from: n[4], pct: n[5] };
		else return null;
	}
	return blooms.length ? { blooms, edge } : null;
}

// The 2×2 ordered-dither thresholds, centered on 0. Four phases split each level into quarters, which hides the steps
// (banding falls to within 0.02 levels of a perfect float glow at 1:1); a finer 4×4 or 8×8 pattern measured no smoother
// and 40-100% larger, because deflate finds a 2-pixel pattern's repeats best.
const BAYER = Float32Array.from([0, 2, 3, 1], (v) => (v + 0.5) / 4 - 0.5);
const th2 = (x, y) => BAYER[((y & 1) << 1) | (x & 1)];

// Random grain: a triangular threshold in (-1, 1) from a hash of the pixel, so a band of rows bakes the same wherever it
// starts. The 2×2 pattern is erased by any redraw that is not pixel-exact (a scaled slide, a half-pixel offset): the
// average of its four phases is the undithered value, and the screen rounds that back into steps. Independent grain
// keeps about half its spread through the same average. Measured in a model of a half-pixel redraw: the 2×2 pattern
// leaves 75 px flat bands (the same as the CSS glow), random grain 2.5 px.
const hash01 = (x, y, s) => {
	let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const thGrain = (x, y) => hash01(x, y, 1) + hash01(x, y, 2) - 1;
const thGrain2 = (x, y) => thGrain(x >> 1, y >> 1);
// The threshold for a dither name; anything else is the 2×2 pattern. A closed switch, not a lookup by name: the name can
// arrive in a worker message.
function thresholdFor(dither) {
	switch (dither) {
		case 'grain':
			return thGrain;
		case 'grain2':
			return thGrain2;
		default:
			return th2;
	}
}

/**
 * One INK at a varying opacity, dithered, as a palette picture with transparency: `{ palette, alpha, indices }`. Every
 * palette entry is the ink; entry `i` is opacity `i/255`. `opacityAt(px, py)` gives the exact opacity (0-1) at a pixel
 * center. Both baked layers are this shape: the glow (the accent; its blooms are all one color) and the vignette (the
 * heading ink). A transparent picture keeps whatever the slide paints underneath (the canvas, a spectrum bar), exactly
 * as the CSS layers did, and an opacity step moves the color by at most 1/255 of the ink's distance from the canvas,
 * so the dither works in quarters of a level.
 * @param {{ width: number, height: number, ink: number[], opacityAt: (px: number, py: number) => number }} o
 */
export function bakeInkIndices({ width: W, height: H, ink, opacityAt, dither = 'ordered' }) {
	const indices = new Uint8Array(W * H);
	const top = fillRows(indices, W, 0, H, opacityAt, thresholdFor(dither));
	return finishInk(indices, top, ink);
}

// Rows y0..y1 of the dithered opacity, as palette indices (index = opacity level). Returns the highest level used.
function fillRows(indices, W, y0, y1, opacityAt, th = th2) {
	let top = 0;
	for (let y = y0; y < y1; y++)
		for (let x = 0; x < W; x++) {
			const o = opacityAt(x + 0.5, y + 0.5);
			// No grain where the layer is empty: nothing to smooth, and the picture compresses better.
			const level = o === 0 ? 0 : Math.min(255, Math.max(0, Math.floor(o * 255 + 0.5 + th(x, y))));
			indices[y * W + x] = level;
			if (level > top) top = level;
		}
	return top;
}

function finishInk(indices, top, ink) {
	const levels = top + 1;
	const palette = new Uint8Array(levels * 3);
	const alpha = new Uint8Array(levels);
	const rgb = ink.map((v) => Math.min(255, Math.max(0, Math.round(v))));
	for (let i = 0; i < levels; i++) {
		palette.set(rgb, i * 3);
		alpha[i] = i;
	}
	return { palette, alpha, indices };
}

/** The glow's opacity at a pixel: the blooms composited one over another, 1 - Π(1 - aᵢ), as the CSS layers composite. */
export function glowOpacity(spec, W, H) {
	const blooms = spec.blooms.map((b) => ({ cx: (b.x / 100) * W, cy: (b.y / 100) * H, irx: 1 / ((b.rx / 100) * W), iry: 1 / ((b.ry / 100) * H), a: b.pct / 100, iend: 100 / b.end }));
	return (px, py) => {
		let clear = 1;
		for (const k of blooms) {
			const dx = (px - k.cx) * k.irx;
			const dy = (py - k.cy) * k.iry;
			const t = Math.sqrt(dx * dx + dy * dy) * k.iend;
			if (t < 1) clear *= 1 - k.a * (1 - t);
		}
		return 1 - clear;
	};
}

/** The vignette's opacity at a pixel: 0 inside `from`% of its radius, rising to `pct`% at the rim and held past it. */
export function edgeOpacity(spec, W, H) {
	const e = spec.edge;
	const cx = (e.x / 100) * W;
	const cy = (e.y / 100) * H;
	const irx = 1 / ((e.rx / 100) * W);
	const iry = 1 / ((e.ry / 100) * H);
	const from = e.from / 100;
	const top = e.pct / 100;
	return (px, py) => {
		const dx = (px - cx) * irx;
		const dy = (py - cy) * iry;
		const t = Math.sqrt(dx * dx + dy * dy);
		return t > from ? top * Math.min(1, (t - from) / (1 - from)) : 0;
	};
}

/**
 * A baked ink layer as palette-PNG bytes with transparency. Same options as `bakeInkIndices`, plus `breathe`: an async
 * function awaited between bands of rows, so a live page stays responsive while a picture bakes.
 */
export async function bakeInkPng({ width: W, height: H, ink, opacityAt, breathe = null, dither = 'ordered' }) {
	const indices = new Uint8Array(W * H);
	let top = 0;
	const BAND = 96;
	for (let y0 = 0; y0 < H; y0 += BAND) {
		top = Math.max(top, fillRows(indices, W, y0, Math.min(H, y0 + BAND), opacityAt, thresholdFor(dither)));
		if (breathe) await breathe();
	}
	const baked = finishInk(indices, top, ink);
	return encodeIndexedPng(W, H, baked.palette, (y0, rows) => indices.subarray(y0 * W, (y0 + rows) * W), { alpha: baked.alpha });
}

/**
 * One baked layer from plain data, so a worker can draw it: the `--fin-bake` text, which layer (`glow` or `edge`), the
 * size, the ink and the dither. Same bytes as `bakeInkPng` with the matching opacity.
 * @param {{ specText: string, layer: 'glow' | 'edge', width: number, height: number, ink: number[], dither?: string }} job
 * @param {(() => Promise<void>) | null} [breathe]
 */
const MAX_EDGE = 4096;
export function bakeLayer({ specText, layer, width, height, ink, dither = 'grain' }, breathe = null) {
	// A job can arrive in a worker message: take only a sane size and a color.
	const size = (n) => Number.isInteger(n) && n > 0 && n <= MAX_EDGE;
	if (!size(width) || !size(height) || !Array.isArray(ink) || ink.length !== 3 || !ink.every(Number.isFinite)) {
		return Promise.reject(new Error('glow-bake: a bad job'));
	}
	const spec = parseBakeSpec(String(specText));
	if (!spec || (layer === 'edge' && !spec.edge)) return Promise.reject(new Error('glow-bake: nothing to draw'));
	const opacityAt = layer === 'edge' ? edgeOpacity(spec, width, height) : glowOpacity(spec, width, height);
	return bakeInkPng({ width, height, ink, opacityAt, breathe, dither });
}

// THE WORKER SIDE. Loaded with `new Worker(<this file>)`, the bake answers draw requests off the page's main thread: a
// fine-grain picture costs about 250 ms to draw and compress, and an older laptop would drop frames while its author types.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
	self.onmessage = async (e) => {
		const { id, job } = e.data || {};
		try {
			const png = await bakeLayer(job);
			self.postMessage({ id, png }, [png.buffer]);
		} catch (err) {
			self.postMessage({ id, error: String(err) });
		}
	};
}

/** `rgb(…)`, `rgba(…)` or `color(srgb …)` as `[r, g, b]` 0-255, or null (also for a fully transparent color: an unset token). */
export function parseCssColor(text) {
	const c = colorCall(text);
	if (!c) return null;
	const srgb = c.fn === 'color' && c.parts[0] === 'srgb';
	if (!srgb && c.fn !== 'rgb' && c.fn !== 'rgba') return null;
	const nums = (srgb ? c.parts.slice(1, 4) : c.parts.slice(0, 3)).map((v) => Number(v) * (srgb ? 255 : 1));
	const alpha = c.slash ?? (c.fn === 'rgba' ? c.parts[3] : undefined);
	// A fully transparent color is an unset token (the registered properties start `transparent`).
	return nums.length === 3 && nums.every(Number.isFinite) && Number.parseFloat(alpha ?? '1') !== 0 ? nums : null;
}

// `fn(a, b c / d)` as its name, its comma- or space-separated parts and what follows a slash, or null.
function colorCall(text) {
	const s = String(text || '').trim().toLowerCase();
	const open = s.indexOf('(');
	const close = s.lastIndexOf(')');
	if (open < 0 || close < open) return null;
	const [body, slash] = s.slice(open + 1, close).split('/');
	return { fn: s.slice(0, open).trim(), parts: body.split(' ').join(',').split(',').filter(Boolean), slash };
}

// THE STORE (glow-apply.mjs) holds finished pictures only, as blob URLs made by the window that owns the store, never a
// bake in flight: a frame torn down mid-bake leaves a promise that never settles, and in Firefox an object a removed frame
// made reads as a dead object. So the entry objects and the blobs are made with the host window's own constructors.
// Room for a deck's radial finishes in both modes and a few aspects; the store drops its least recently used picture.
export const STORE_PICTURE_CAP = 24;
function keep(store, key, glowBytes, edgeBytes) {
	// Another page drew the same picture first: keep theirs, which slides may already show.
	if (store.pics.has(key)) return;
	const host = store.host;
	const url = (bytes) => (bytes ? host.URL.createObjectURL(new host.Blob([bytes], { type: 'image/png' })) : '');
	const pic = new host.Object();
	pic.glow = url(glowBytes);
	pic.edge = url(edgeBytes);
	store.pics.set(key, pic);
	while (store.pics.size > STORE_PICTURE_CAP) {
		const [oldest, old] = store.pics.entries().next().value;
		store.pics.delete(oldest);
		for (const u of [old.glow, old.edge]) if (u) host.URL.revokeObjectURL(u);
	}
	announce(store);
}
const inFlight = new Map(); // key → this frame's bake

/** Yield to the browser between bands of rows, so a bake is many short tasks rather than one long one. */
const breathe = () => new Promise((r) => setTimeout(r, 0));

// THE PAGE SIDE of the worker: one worker per page, started on first use from `workerSrc` (the bake file's own URL; the
// on-demand loader passes it). Where none can start (no URL, a refusing browser or policy, a worker error), drawing
// happens here on the main thread in short bands, as before.
function layerBaker(win, workerSrc) {
	const here = (win.__latticeGlowWorker ||= { worker: null, broken: !workerSrc || typeof win.Worker !== 'function', next: 0, waiting: new Map() });
	const onPage = (job) => bakeLayer(job, breathe);
	if (here.broken) return onPage;
	if (!here.worker) {
		try {
			here.worker = new win.Worker(workerSrc);
		} catch {
			here.broken = true;
			return onPage;
		}
		here.worker.onmessage = (e) => {
			const { id, png } = e.data || {};
			const w = here.waiting.get(id);
			if (!w) return;
			here.waiting.delete(id);
			if (png) w.resolve(png);
			else onPage(w.job).then(w.resolve, w.reject);
		};
		here.worker.onerror = () => {
			here.broken = true;
			for (const w of here.waiting.values()) onPage(w.job).then(w.resolve, w.reject);
			here.waiting.clear();
		};
	}
	return (job) =>
		here.broken
			? onPage(job)
			: new Promise((resolve, reject) => {
					const id = ++here.next;
					here.waiting.set(id, { job, resolve, reject });
					here.worker.postMessage({ id, job });
				});
}

// THE GRAIN TIER, chosen once per session. Fine grain looks best (owner, 2026-12-22); grain in 2 px blocks costs about
// two thirds of the time and half the memory and still breaks the steps after a scaled redraw. The bake runs while the
// page is idle, in short bands, so a slow bake only makes the grain arrive later; the fallback is for a machine that
// asks to save data, has 2 GB of memory or less, or would take longer than the budget to draw one fine picture.
export const GRAIN_BUDGET_MS = 1500;
// Fine grain spends most of its time compressing: measured, drawing is about 1/5.5 of the whole.
const FINE_COST_PER_FILL = 5.5;
const PROBE_ROWS = 96;
/** The grain for this machine: 'grain' (fine) or 'grain2' (2 px blocks). PURE. */
export function chooseGrain({ saveData = false, deviceMemory = 0, projectedMs = 0 } = {}) {
	if (saveData || (deviceMemory > 0 && deviceMemory <= 2)) return 'grain2';
	return projectedMs > GRAIN_BUDGET_MS ? 'grain2' : 'grain';
}
// Time one band of fine grain and project the whole picture from it. The band runs twice and the faster run counts:
// the first run of fresh code is unoptimized and reads several times slower than the bake will run.
function projectFineMs(W, H, opacityAt, now) {
	const scratch = new Uint8Array(W * PROBE_ROWS);
	let best = Number.POSITIVE_INFINITY;
	for (let run = 0; run < 2; run++) {
		const t0 = now();
		fillRows(scratch, W, 0, PROBE_ROWS, opacityAt, thGrain);
		best = Math.min(best, now() - t0);
	}
	return best * (H / PROBE_ROWS) * FINE_COST_PER_FILL;
}
function machine(win) {
	const nav = win.navigator || {};
	return { saveData: Boolean(nav.connection?.saveData), deviceMemory: Number(nav.deviceMemory) || 0 };
}

/**
 * Draw every finish glow the page asks for and has no picture of yet, and leave the pictures in the shared store;
 * glow-apply.mjs puts them on slides only where the change cannot be seen. The colors and spec come from the finish layer's
 * computed style (`--fin-bake`, `--fin-bake-accent`, `--fin-bake-ink`, registered colors in base.finish.css § GLOW BAKE),
 * so reading changes nothing on the page. The runtime calls it as it creates finish layers: decoding starts at once, drawing
 * waits for the page to be idle. Resolves when every picture is drawn (a call that joins a wait already queued, at once).
 * @param {Document} doc
 * @param {{ longEdge?: number, tier?: string, workerSrc?: string, inPlace?: boolean }} [opts]  `tier` skips the machine
 *   check (tests); `workerSrc` is this file's URL, to draw in a worker; `inPlace`, the pass follows an edit in place.
 */
const idleQueued = new WeakSet();
export async function bakeGlows(doc, { longEdge = BAKE_LONG_EDGE, tier = '', workerSrc = '', inPlace = false } = {}) {
	const win = doc.defaultView;
	const store = glowStore(win);
	if (!store) return;
	// Decode and show what is drawn at once (a page still hidden, Present before it is revealed, is then ready by its
	// first visible frame); draw the rest once the page is idle, one wait for a burst of calls.
	applyReadyGlows(doc, inPlace);
	if (idleQueued.has(win)) return;
	idleQueued.add(win);
	await new Promise((go) => (win.requestIdleCallback ? win.requestIdleCallback(go, { timeout: 1000 }) : win.setTimeout(go, 50)));
	idleQueued.delete(win);
	const missing = [...applyReadyGlows(doc)];
	// The slides on screen first, then every other radial finish the stylesheets define, in the same colors: a deck
	// that changes finish from slide to slide has each next slide's picture ready before it is shown.
	const wanted = [...missing, ...siblingKeys(doc, missing)].filter((key) => !store.pics.has(key));
	// Nothing to draw (a finish with no glow, or every picture already in the store): start no worker.
	if (!wanted.length) return;
	const draw = layerBaker(win, workerSrc);
	for (const key of wanted) {
		if (store.pics.has(key) || inFlight.has(key)) continue;
		const ask = readKey(key, longEdge);
		if (!ask) continue;
		const { spec, accent, ink, width, height } = ask;
		const opacityAt = glowOpacity(spec, width, height);
		if (!store.tier) store.tier = tier || chooseGrain({ ...machine(win), projectedMs: projectFineMs(width, height, opacityAt, () => win.performance.now()) });
		const dither = store.tier;
		const specText = key.slice(0, key.indexOf('|'));
		const job = Promise.all([
			draw({ specText, layer: 'glow', width, height, ink: accent, dither }),
			spec.edge ? draw({ specText, layer: 'edge', width, height, ink, dither }) : null,
		])
			.then(([g, e]) => keep(store, key, g, e))
			.catch(() => {})
			.finally(() => inFlight.delete(key));
		inFlight.set(key, job);
		// One picture at a time: the slides on screen are not kept waiting behind the rest. `keep` announces each one to
		// every listening page, this one included.
		await job;
	}
}

// Every `--fin-bake` spec the page's stylesheets declare, as keys in the colors and aspect of the given keys.
const SIBLING_CAP = 8;
function siblingKeys(doc, keys) {
	if (!keys.length) return [];
	const specs = new Set();
	const walk = (rules) => {
		for (const rule of rules) {
			if (specs.size >= SIBLING_CAP) return;
			const v = rule.style?.getPropertyValue('--fin-bake').trim();
			if (v && v !== 'none') specs.add(v);
			if (rule.cssRules) walk(rule.cssRules);
		}
	};
	for (const sheet of doc.styleSheets || []) {
		try {
			walk(sheet.cssRules);
		} catch {
			// a cross-origin sheet cannot be read
		}
	}
	// The ink comes from the page: a key for a finish with no vignette carries none, and a sibling with one needs it.
	const first = doc.querySelector?.('section.finish > .finish-layer');
	const ink = first ? doc.defaultView.getComputedStyle(first).getPropertyValue('--fin-bake-ink').trim() : '';
	const out = [];
	for (const key of keys) {
		const [, accent, , aspect] = key.split('|');
		for (const spec of specs) {
			const edge = spec.includes(';e ') || spec.startsWith('"e ');
			out.push(`${spec}|${accent}|${edge ? ink : ''}|${aspect}`);
		}
	}
	return out;
}

// The picture a key (glow-apply.mjs `glowKey`) names: its spec, its two colors and its size at the bake's long edge.
function readKey(key, longEdge) {
	const [specText, accentText, inkText, aspectText] = key.split('|');
	const spec = parseBakeSpec(specText);
	if (!spec) return null;
	const accent = parseCssColor(accentText);
	const ink = spec.edge ? parseCssColor(inkText) : null;
	if (!accent || (spec.edge && !ink)) return null;
	const aspect = Number(aspectText) > 0 ? Number(aspectText) : 16 / 9;
	const width = aspect >= 1 ? longEdge : Math.round(longEdge * aspect);
	const height = aspect >= 1 ? Math.round(longEdge / aspect) : longEdge;
	return { spec, accent, ink, width, height };
}
