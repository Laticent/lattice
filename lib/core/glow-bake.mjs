// lib/core/glow-bake.mjs — the GLOW BAKE: a finish's faint full-bleed glow drawn once, already smoothed, as a small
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
// ONE PICTURE, EVERY SURFACE (HARD RULE #1): the live runtime and each export path call `bakeGlows` on the page before it
// is shown or photographed. The picture is opaque (glow over the canvas), so it needs no export-safe twin.

import { encodeIndexedPng } from '@laticent/lastra';

/** The picture's long edge in pixels: 1:1 on a 1080p screen; a viewer scaling it from 0.75× to 2× (4K) keeps most of the smoothing. */
export const BAKE_LONG_EDGE = 1920;

/**
 * The `--fin-bake` spec as numbers. `w size x y pct end` is a bloom, top layer first: a circle `size`% of the box on each
 * axis, centered at `x`% `y`%, the accent at `pct`% fading to nothing at `end`% of its radius. `e size x y from pct` is the
 * vignette: the heading ink rising from 0 at `from`% of its radius to `pct`% at the rim, and held past it. `none`, an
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
		if (kind === 'w' && n.length === 5) blooms.push({ size: n[0], x: n[1], y: n[2], pct: n[3], end: n[4] });
		else if (kind === 'e' && n.length === 5) edge = { size: n[0], x: n[1], y: n[2], from: n[3], pct: n[4] };
		else return null;
	}
	return blooms.length ? { blooms, edge } : null;
}

// The 2×2 ordered-dither thresholds, centered on 0. Four phases split each level into quarters, which hides the steps
// (banding falls to within 0.02 levels of a perfect float glow at 1:1); a finer 4×4 or 8×8 pattern measured no smoother
// and 40-100% larger, because deflate finds a 2-pixel pattern's repeats best.
const BAYER = Float32Array.from([0, 2, 3, 1], (v) => (v + 0.5) / 4 - 0.5);
const th2 = (x, y) => BAYER[((y & 1) << 1) | (x & 1)];

/**
 * One INK at a varying opacity, dithered, as a palette picture with transparency: `{ palette, alpha, indices }`. Every
 * palette entry is the ink; entry `i` is opacity `i/255`. `opacityAt(px, py)` gives the exact opacity (0-1) at a pixel
 * center. Both baked layers are this shape: the glow (the accent; its blooms are all one color) and the vignette (the
 * heading ink). A transparent picture keeps whatever the slide paints underneath (the canvas, a spectrum bar), exactly
 * as the CSS layers did, and an opacity step moves the color by at most 1/255 of the ink's distance from the canvas,
 * so the dither works in quarters of a level.
 * @param {{ width: number, height: number, ink: number[], opacityAt: (px: number, py: number) => number }} o
 */
export function bakeInkIndices({ width: W, height: H, ink, opacityAt }) {
	const indices = new Uint8Array(W * H);
	let top = 0;
	for (let y = 0; y < H; y++)
		for (let x = 0; x < W; x++) {
			const level = Math.min(255, Math.max(0, Math.floor(opacityAt(x + 0.5, y + 0.5) * 255 + 0.5 + th2(x, y))));
			indices[y * W + x] = level;
			if (level > top) top = level;
		}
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
	const blooms = spec.blooms.map((b) => ({ cx: (b.x / 100) * W, cy: (b.y / 100) * H, irx: 1 / ((b.size / 100) * W), iry: 1 / ((b.size / 100) * H), a: b.pct / 100, iend: 100 / b.end }));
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
	const irx = 1 / ((e.size / 100) * W);
	const iry = 1 / ((e.size / 100) * H);
	const from = e.from / 100;
	const top = e.pct / 100;
	return (px, py) => {
		const dx = (px - cx) * irx;
		const dy = (py - cy) * iry;
		const t = Math.sqrt(dx * dx + dy * dy);
		return t > from ? top * Math.min(1, (t - from) / (1 - from)) : 0;
	};
}

/** A baked ink layer as palette-PNG bytes with transparency. Same options as `bakeInkIndices`. */
export async function bakeInkPng(o) {
	const baked = bakeInkIndices(o);
	const W = o.width;
	return encodeIndexedPng(W, o.height, baked.palette, (y0, rows) => baked.indices.subarray(y0 * W, (y0 + rows) * W), { alpha: baked.alpha });
}

/** `rgb(…)`, `rgba(…)` or `color(srgb …)` as `[r, g, b]` 0-255, or null. A browser's computed color is one of these. */
export function parseCssColor(text) {
	const s = String(text || '').trim().toLowerCase();
	const open = s.indexOf('(');
	const close = s.lastIndexOf(')');
	if (open < 0 || close < open) return null;
	const fn = s.slice(0, open).trim();
	const parts = s.slice(open + 1, close).split('/')[0].split(' ').join(',').split(',').filter(Boolean);
	if ((fn === 'rgb' || fn === 'rgba') && parts.length >= 3) {
		const n = parts.slice(0, 3).map(Number);
		return n.every(Number.isFinite) ? n : null;
	}
	if (fn === 'color' && parts[0] === 'srgb' && parts.length >= 4) {
		const n = parts.slice(1, 4).map((v) => Number(v) * 255);
		return n.every(Number.isFinite) ? n : null;
	}
	return null;
}

const toDataUri = (bytes) => {
	if (typeof Buffer === 'function') return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
	return `data:image/png;base64,${btoa(s)}`;
};

// One picture per (spec, colors, size): a deck whose slides share a finish and a canvas bakes once.
const CACHE = new Map();

/**
 * Bake every finish backdrop on the page whose finish writes `--fin-bake`, and show the picture in place of the CSS glow:
 * an inline background on the `.backdrop` (the glow), and the vignette's own picture in `--fin-edge`, which its `::after` draws. A backdrop whose spec or
 * colors change bakes again; one whose finish stops asking goes back to the CSS glow. Resolves when every picture is in
 * place (an export awaits it before it photographs a slide).
 * @param {Document} doc
 * @param {{ longEdge?: number }} [opts]
 */
export async function bakeGlows(doc, { longEdge = BAKE_LONG_EDGE } = {}) {
	const view = doc.defaultView;
	const jobs = [];
	for (const bd of doc.querySelectorAll('section.finish > .backdrop')) {
		const cs = view.getComputedStyle(bd);
		const spec = parseBakeSpec(cs.getPropertyValue('--fin-bake'));
		if (!spec) {
			if (bd.hasAttribute('data-glow-baked')) unbake(bd);
			continue;
		}
		const probe = doc.createElement('i');
		probe.style.cssText = 'position:absolute;visibility:hidden';
		bd.appendChild(probe);
		const read = (v) => {
			probe.style.color = `var(${v})`;
			return parseCssColor(view.getComputedStyle(probe).color);
		};
		const canvas = read('--fin-canvas');
		const accent = read('--field-accent');
		const heading = read('--text-heading');
		probe.remove();
		if (!canvas || !accent || !heading) continue;
		const box = bd.getBoundingClientRect();
		const ratio = box.width > 0 && box.height > 0 ? box.height / box.width : 9 / 16;
		const width = ratio <= 1 ? longEdge : Math.round(longEdge / ratio);
		const height = ratio <= 1 ? Math.round(longEdge * ratio) : longEdge;
		const key = `${cs.getPropertyValue('--fin-bake').trim()}|${canvas}|${accent}|${heading}|${width}x${height}`;
		if (bd.getAttribute('data-glow-baked') === key) continue;
		const bake = (kind, make) => {
			const k = `${kind}|${key}`;
			if (!CACHE.has(k)) CACHE.set(k, make().then((png) => (png ? toDataUri(png) : null)));
			return CACHE.get(k);
		};
		const glow = bake('glow', () => bakeInkPng({ width, height, ink: accent, opacityAt: glowOpacity(spec, width, height) }));
		const edge = spec.edge ? bake('edge', () => bakeInkPng({ width, height, ink: heading, opacityAt: edgeOpacity(spec, width, height) })) : Promise.resolve(null);
		jobs.push(
			Promise.all([glow, edge]).then(([g, e]) => {
				if (!g || (spec.edge && !e)) return;
				bd.style.backgroundImage = `url("${g}")`;
				bd.style.backgroundSize = '100% 100%';
				bd.style.backgroundRepeat = 'no-repeat';
				bd.style.backgroundPosition = '0 0';
				if (e) {
					bd.style.setProperty('--fin-edge', `url("${e}")`);
					bd.style.setProperty('--fin-edge-size', '100% 100%');
					bd.style.setProperty('--fin-edge-position', '0 0');
				}
				bd.setAttribute('data-glow-baked', key);
			}),
		);
	}
	await Promise.all(jobs);
}

function unbake(bd) {
	for (const p of ['background-image', 'background-size', 'background-repeat', 'background-position', '--fin-edge', '--fin-edge-size', '--fin-edge-position']) bd.style.removeProperty(p);
	bd.removeAttribute('data-glow-baked');
}
