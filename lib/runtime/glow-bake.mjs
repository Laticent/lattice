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
const THRESHOLDS = { ordered: th2, grain: thGrain, grain2: (x, y) => thGrain(x >> 1, y >> 1) };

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
	const top = fillRows(indices, W, 0, H, opacityAt, THRESHOLDS[dither]);
	return finishInk(indices, top, ink);
}

// Rows y0..y1 of the dithered opacity, as palette indices (index = opacity level). Returns the highest level used.
function fillRows(indices, W, y0, y1, opacityAt, th = th2) {
	let top = 0;
	for (let y = y0; y < y1; y++)
		for (let x = 0; x < W; x++) {
			const level = Math.min(255, Math.max(0, Math.floor(opacityAt(x + 0.5, y + 0.5) * 255 + 0.5 + th(x, y))));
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
		top = Math.max(top, fillRows(indices, W, y0, Math.min(H, y0 + BAND), opacityAt, THRESHOLDS[dither]));
		if (breathe) await breathe();
	}
	const baked = finishInk(indices, top, ink);
	return encodeIndexedPng(W, H, baked.palette, (y0, rows) => indices.subarray(y0 * W, (y0 + rows) * W), { alpha: baked.alpha });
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

const toDataUri = (bytes) => {
	if (typeof Buffer === 'function') return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
	return `data:image/png;base64,${btoa(s)}`;
};

// THE SHARED CACHE holds finished pictures only (data-URI strings), never a bake in flight: a frame torn down mid-bake
// (the Studio rewrites its preview on every edit) would leave a promise that never settles, and that look would never
// bake again. Bakes in flight are this frame's own. The cache is capped by characters and drops its oldest entries.
const CACHE = new Map();
export const CACHE_CHAR_CAP = 8_000_000;
export function remember(cache, key, uri) {
	cache.delete(key);
	cache.set(key, uri);
	let total = 0;
	for (const v of cache.values()) total += v.length;
	for (const k of cache.keys()) {
		if (total <= CACHE_CHAR_CAP) break;
		total -= cache.get(k).length;
		cache.delete(k);
	}
}
const inFlight = new Map(); // key → this frame's Promise<string|null>
// What each backdrop last asked for, so a bake that finishes after the slide changed writes nothing.
const wanted = new WeakMap();

/** Yield to the browser between bands of rows, so a bake is many short tasks rather than one long one. */
const breathe = () => new Promise((r) => setTimeout(r, 0));

/**
 * Bake every finish backdrop on the page whose finish writes `--fin-bake`. The colors are read from the backdrop's own
 * computed style (`--fin-bake-accent`, `--fin-bake-ink`, registered as colors in base.finish.css § GLOW BAKE, so they
 * arrive resolved), so reading changes nothing on the page. The pictures are stored on the backdrop as
 * `--fin-wash-baked` / `--fin-edge-baked`, which base.finish.css swaps into the wash and edge slots on screen only
 * (textures and the mark keep their CSS). A backdrop whose finish stops asking goes back to the CSS glow. Resolves when
 * every picture is in place.
 * @param {Document} doc
 * @param {{ longEdge?: number, cache?: Map<string, string> }} [opts]  `cache`: a host that rewrites its frame passes one
 *   that outlives the frame, so an edit that keeps the finish and colors bakes nothing.
 */
export async function bakeGlows(doc, { longEdge = BAKE_LONG_EDGE, cache = CACHE } = {}) {
	const jobs = [];
	for (const bd of doc.querySelectorAll('section.finish > .backdrop')) {
		const ask = readBackdrop(bd, doc.defaultView, longEdge);
		if (!ask) {
			wanted.delete(bd);
			if (bd.hasAttribute('data-glow-baked')) unbake(bd);
			continue;
		}
		wanted.set(bd, ask.key);
		if (bd.getAttribute('data-glow-baked') === ask.key) continue;
		const { spec, accent, ink, width, height } = ask;
		const glow = picture(cache, ask.glowKey, () => bakeInkPng({ width, height, ink: accent, opacityAt: glowOpacity(spec, width, height), breathe }));
		const edge = spec.edge ? picture(cache, ask.edgeKey, () => bakeInkPng({ width, height, ink, opacityAt: edgeOpacity(spec, width, height), breathe })) : Promise.resolve(null);
		jobs.push(Promise.all([glow, edge]).then(([g, e]) => applyBaked(bd, ask, g, e)));
	}
	await Promise.all(jobs);
}

// What a backdrop asks to have baked, or null: its spec, its two colors (from the registered color properties) and the
// picture size, with a key for each picture that names only what draws it.
function readBackdrop(bd, view, longEdge) {
	const cs = view.getComputedStyle(bd);
	const spec = parseBakeSpec(cs.getPropertyValue('--fin-bake'));
	if (!spec) return null;
	const accent = parseCssColor(cs.getPropertyValue('--fin-bake-accent'));
	const ink = spec.edge ? parseCssColor(cs.getPropertyValue('--fin-bake-ink')) : null;
	if (!accent || (spec.edge && !ink)) return null;
	const box = bd.getBoundingClientRect();
	const ratio = box.width > 0 && box.height > 0 ? box.height / box.width : 9 / 16;
	const width = ratio <= 1 ? longEdge : Math.round(longEdge / ratio);
	const height = ratio <= 1 ? Math.round(longEdge * ratio) : longEdge;
	const glowKey = `glow|${spec.blooms.map((b) => Object.values(b).join(' ')).join(';')}|${accent}|${width}x${height}`;
	const edgeKey = spec.edge ? `edge|${Object.values(spec.edge).join(' ')}|${ink}|${width}x${height}` : '';
	return { spec, accent, ink, width, height, glowKey, edgeKey, key: `${glowKey}#${edgeKey}` };
}

// A picture by key: from the shared cache when finished, else this frame's bake in flight, else a new bake.
function picture(cache, key, make) {
	if (cache.has(key)) return Promise.resolve(cache.get(key));
	if (!inFlight.has(key)) {
		const job = make()
			.then((png) => {
				const uri = toDataUri(png);
				remember(cache, key, uri);
				return uri;
			})
			.catch(() => null)
			.finally(() => inFlight.delete(key));
		inFlight.set(key, job);
	}
	return inFlight.get(key);
}

// Show the baked pictures, if the slide still asks for them (it may have changed while they baked). base.finish.css
// § GLOW BAKE swaps them into the wash and edge slots on screen only.
function applyBaked(bd, ask, g, e) {
	if (!g || (ask.spec.edge && !e) || !bd.isConnected || wanted.get(bd) !== ask.key) return;
	bd.style.setProperty('--fin-wash-baked', `url("${g}")`);
	if (e) {
		bd.style.setProperty('--fin-edge-baked', `url("${e}")`);
		bd.setAttribute('data-glow-baked-edge', '');
	} else {
		bd.style.removeProperty('--fin-edge-baked');
		bd.removeAttribute('data-glow-baked-edge');
	}
	bd.setAttribute('data-glow-baked', ask.key);
}

function unbake(bd) {
	for (const p of ['--fin-wash-baked', '--fin-edge-baked']) bd.style.removeProperty(p);
	bd.removeAttribute('data-glow-baked');
	bd.removeAttribute('data-glow-baked-edge');
}
