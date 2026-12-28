// resize — Lanczos-3, the one downscale Feybon's slide camera trusts for a photograph.
//
// A browser's canvas scales with a bilinear filter, or mipmaps and a cubic at `imageSmoothingQuality = 'high'`, and the
// camera's first shrink (halving steps, each a 2x2 average, then one bilinear step) kept 35 to 47% of the fine detail a
// Lanczos resize keeps (Laplacian variance against the original resized with Lanczos, three photos;
// engineering/decisions/2026-11-03-pictures-at-drawn-size.md). A photo came out visibly softer than the original. This is
// the reference filter, written out: separable, two passes, the kernel widened by the scale so every source pixel counts.
//
// STREAMED, for a phone. The source is read in strips through `readRows` (the camera reads 64 rows at a time off a scratch
// canvas, never a 48 MB copy of a 12-megapixel photo), each source row is resized across once, and only the rows the vertical
// filter still needs are kept: a few dozen rows of the OUTPUT's width, not a source-tall buffer.
//
// Pure: RGBA bytes in, RGBA bytes out, no DOM. Colors are weighted by alpha, so a transparent pixel lends no color to its
// neighbors (no dark halo at a transparent edge).

import { type AbortSignalLike, runSteps, runStepsSync } from './decode/steps.js';

/** RGBA bytes, 4 a pixel, row after row. */
export type Pixels = Uint8ClampedArray | Uint8Array;
/** Returns source rows `y` to `y + n - 1`: `n * width * 4` RGBA bytes. */
export type RowReader = (y: number, n: number) => Pixels;
/** One output index: the first source index it reads and the normalized weights of the source pixels from there. */
export interface LanczosTap {
	first: number;
	w: Float32Array;
}

const LANCZOS_LOBES = 3;

function lanczosSinc(x: number): number {
	if (x === 0) return 1;
	const p = Math.PI * x;
	return Math.sin(p) / p;
}

/** For each output index, the first source index and the normalized weights of the source pixels it reads. */
export function lanczosWeights(srcLen: number, dstLen: number): LanczosTap[] {
	const scale = srcLen / dstLen;
	const stretch = Math.max(1, scale);
	const support = LANCZOS_LOBES * stretch;
	const out: LanczosTap[] = new Array(dstLen);
	for (let i = 0; i < dstLen; i++) {
		const center = (i + 0.5) * scale;
		const first = Math.max(0, Math.floor(center - support));
		const last = Math.min(srcLen - 1, Math.ceil(center + support) - 1);
		const w = new Float32Array(last - first + 1);
		let sum = 0;
		for (let j = first; j <= last; j++) {
			const x = (j + 0.5 - center) / stretch;
			const v = Math.abs(x) < LANCZOS_LOBES ? lanczosSinc(x) * lanczosSinc(x / LANCZOS_LOBES) : 0;
			w[j - first] = v;
			sum += v;
		}
		if (sum !== 0) for (let k = 0; k < w.length; k++) w[k] /= sum;
		out[i] = { first, w };
	}
	return out;
}

/**
 * Resize RGBA pixels to `dw` x `dh` with a Lanczos-3 filter.
 * @param {Uint8ClampedArray|Uint8Array|((y: number, n: number) => Uint8ClampedArray|Uint8Array)} src  RGBA bytes, `sw * sh * 4`
 *   of them, or a reader that returns rows `y` to `y + n - 1` (`n * sw * 4` bytes)
 * @param {number} sw @param {number} sh
 * @param {number} dw @param {number} dh
 * @param {number} [strip]  rows per read, for a reader
 * @returns {Uint8ClampedArray}  RGBA, `dw * dh * 4` bytes
 */
export function lanczosResize(src: Pixels | RowReader, sw: number, sh: number, dw: number, dh: number, strip = 64): Uint8ClampedArray {
	return runStepsSync(lanczosSteps(src, sw, sh, dw, dh, strip));
}

/**
 * `lanczosResize` for a page: the same bytes, giving the event loop a turn after every strip it reads, so a large photo
 * never holds the page. With `holdMs`, only after a strip that ends at least that long since the last turn: every turn lets
 * the page repaint, and WebKit's repaints made an export of 16 photos 7% longer at one turn a strip. Rejects with
 * `signal.reason` once the signal aborts.
 */
export function lanczosResizeAsync(src: Pixels | RowReader, sw: number, sh: number, dw: number, dh: number, opts?: { strip?: number; signal?: AbortSignalLike; holdMs?: number }): Promise<Uint8ClampedArray> {
	return runSteps(() => lanczosSteps(src, sw, sh, dw, dh, opts?.strip ?? 64), opts?.signal, opts?.holdMs);
}

function* lanczosSteps(src: Pixels | RowReader, sw: number, sh: number, dw: number, dh: number, strip: number): Generator<void, Uint8ClampedArray> {
	const readRows: RowReader = typeof src === 'function' ? src : (y, n) => src.subarray(y * sw * 4, (y + n) * sw * 4);
	const table = acrossTable(sw, dw);
	const vy = lanczosWeights(sh, dh);
	// Resized-across source rows, premultiplied, by source row index; dropped once no later output row reads them.
	const rows = new Map<number, Float32Array>();
	let block: Pixels | null = null;
	let blockY = 0;
	let blockN = 0;
	let opaque = false;
	let reads = 0;
	// Hand this loop pixels from ONE window. Every iframe has a `Uint8ClampedArray` type of its own, and once V8 has met five
	// of them here it stops optimizing the reads below, for good: the same photo then took 1.31 s instead of 0.32 s.
	const across = (y: number): Float32Array => {
		let row = rows.get(y);
		if (row) return row;
		if (!block || y < blockY || y >= blockY + blockN) {
			blockY = y;
			blockN = Math.min(strip, sh - y);
			block = readRows(blockY, blockN);
			opaque = isOpaque(block, blockN * sw * 4);
			reads++;
		}
		const base = (y - blockY) * sw * 4;
		row = new Float32Array(dw * 4);
		if (opaque) squeezeOpaque(block, base, row, table);
		else squeezeRow(block, base, row, table);
		rows.set(y, row);
		return row;
	};
	const out = new Uint8ClampedArray(dw * dh * 4);
	for (let y = 0; y < dh; y++) {
		const { first, w } = vy[y];
		for (const k of rows.keys()) if (k < first) rows.delete(k);
		const src0: Float32Array[] = [];
		for (let k = 0; k < w.length; k++) {
			const before = reads;
			src0.push(across(first + k));
			if (reads > before) yield;
		}
		const o0 = y * dw * 4;
		for (let x = 0; x < dw * 4; x += 4) {
			let r = 0;
			let g = 0;
			let b = 0;
			let a = 0;
			for (let k = 0; k < w.length; k++) {
				const row = src0[k];
				const wk = w[k];
				r += row[x] * wk;
				g += row[x + 1] * wk;
				b += row[x + 2] * wk;
				a += row[x + 3] * wk;
			}
			const o = o0 + x;
			// Under half a level of alpha the pixel rounds to transparent, and its color is filter ringing: leave it 0.
			if (a >= 0.5) {
				out[o] = r / a;
				out[o + 1] = g / a;
				out[o + 2] = b / a;
			}
			out[o + 3] = a;
		}
	}
	return out;
}

/** The weights of a whole row's resize, in flat arrays: output pixel `x` reads `count[x]` source pixels from `first[x]`. */
interface AcrossTable {
	/** Slots per output pixel in `w` and `w255`: `x * span` is where pixel `x`'s weights start. */
	span: number;
	first: Int32Array;
	count: Int32Array;
	w: Float32Array;
	/** 255 times each weight: what an opaque pixel's color is multiplied by. */
	w255: Float64Array;
	/** The alpha each output pixel gets when every source pixel is opaque. */
	alpha: Float32Array;
}

function acrossTable(sw: number, dw: number): AcrossTable {
	const hx = lanczosWeights(sw, dw);
	const span = hx.reduce((n, t) => Math.max(n, t.w.length), 0);
	const t: AcrossTable = { span, first: new Int32Array(dw), count: new Int32Array(dw), w: new Float32Array(dw * span), w255: new Float64Array(dw * span), alpha: new Float32Array(dw) };
	for (let x = 0; x < dw; x++) {
		const { first, w } = hx[x];
		t.first[x] = first;
		t.count[x] = w.length;
		t.w.set(w, x * span);
		let a = 0;
		for (let k = 0; k < w.length; k++) {
			const al = 255 * w[k];
			t.w255[x * span + k] = al;
			a += al;
		}
		t.alpha[x] = a;
	}
	return t;
}

/** Whether the first `n` bytes hold only opaque pixels, as a photo's always do. */
function isOpaque(px: Pixels, n: number): boolean {
	for (let i = 3; i < n; i += 4) if (px[i] !== 255) return false;
	return true;
}

/** One source row, from byte `base`, resized across into `row`, premultiplied. */
function squeezeRow(px: Pixels, base: number, row: Float32Array, { span, first, count, w }: AcrossTable): void {
	for (let x = 0; x < first.length; x++) {
		let r = 0;
		let g = 0;
		let b = 0;
		let a = 0;
		let p = base + first[x] * 4;
		for (let k = x * span, end = k + count[x]; k < end; k++, p += 4) {
			const al = px[p + 3] * w[k];
			r += px[p] * al;
			g += px[p + 1] * al;
			b += px[p + 2] * al;
			a += al;
		}
		const o = x * 4;
		row[o] = r;
		row[o + 1] = g;
		row[o + 2] = b;
		row[o + 3] = a;
	}
}

/** `squeezeRow` for an opaque row: the same sums, with the alpha work done once for the whole picture (a photo in 5 to 16% less time). */
function squeezeOpaque(px: Pixels, base: number, row: Float32Array, { span, first, count, w255, alpha }: AcrossTable): void {
	for (let x = 0; x < first.length; x++) {
		let r = 0;
		let g = 0;
		let b = 0;
		let p = base + first[x] * 4;
		for (let k = x * span, end = k + count[x]; k < end; k++, p += 4) {
			const al = w255[k];
			r += px[p] * al;
			g += px[p + 1] * al;
			b += px[p + 2] * al;
		}
		const o = x * 4;
		row[o] = r;
		row[o + 1] = g;
		row[o + 2] = b;
		row[o + 3] = alpha[x];
	}
}
