// The PNG writer's row filter, held to the PNG specification: every row's bytes are compared with an oracle that tries all five
// filters one at a time and keeps the smallest sum, the lowest number on a tie. The writer takes shortcuts (a row the same as the
// one above is not searched), and a shortcut that chose differently would change the bytes of every exported picture.
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePng, PNG_BAND } from './png';

function oracle(px: Uint8Array, w: number, h: number, bpp: number): number[] {
	const at = (x: number, y: number) => (x < 0 || y < 0 ? 0 : px[(y * w + Math.floor(x / bpp)) * 4 + (x % bpp)]);
	const out: number[] = [];
	for (let y = 0; y < h; y++) {
		const tries = [0, 1, 2, 3, 4].map((f) =>
			Array.from({ length: w * bpp }, (_, x) => {
				const [a, b, c] = [at(x - bpp, y), at(x, y - 1), x < bpp ? 0 : at(x - bpp, y - 1)];
				const p = a + b - c;
				const near = [a, b, c].reduce((n, v) => (Math.abs(p - v) < Math.abs(p - n) ? v : n));
				return (at(x, y) - [0, a, b, Math.floor((a + b) / 2), near][f]) & 0xff;
			}),
		);
		const sums = tries.map((t) => t.reduce((n, v) => n + (v < 128 ? v : 256 - v), 0));
		const best = sums.indexOf(Math.min(...sums));
		out.push(best, ...tries[best]);
	}
	return out;
}

/** The file's color type and its filtered rows, inflated. */
function filtered(file: Uint8Array) {
	const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
	const idat: Uint8Array[] = [];
	for (let p = 8; p < file.length; p += 12 + view.getUint32(p)) {
		if (String.fromCharCode(...file.subarray(p + 4, p + 8)) === 'IDAT') idat.push(file.subarray(p + 8, p + 8 + view.getUint32(p)));
	}
	return { type: file[25], rows: [...inflateSync(Buffer.concat(idat))] };
}

/** Rows of every kind: flat, all zero, repeated, a gradient, noise, and a repeat across the edge of a band. */
function picture(w: number, h: number, alpha: boolean) {
	const px = new Uint8Array(w * h * 4);
	let seed = 7;
	const noise = () => (seed = (seed * 48271) % 2147483647) & 255;
	for (let y = 0; y < h; y++) {
		const kind = y >= PNG_BAND - 2 && y <= PNG_BAND + 1 ? 3 : Math.floor(y / 3) % 6;
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4;
			if (y && (kind === 3 || kind === 5)) px.copyWithin(i, i - w * 4, i - w * 4 + 4);
			else px.set(kind === 0 ? [40, 80, 120, 255] : kind === 1 ? [0, 0, 0, alpha ? 0 : 255] : kind === 2 ? [x * 3, y * 5, x + y, 255] : [noise(), noise(), noise(), alpha ? noise() : 255], i);
		}
	}
	return px;
}

describe('the PNG writer picks the filter the specification asks for, on every row', () => {
	for (const alpha of [false, true]) {
		for (const [w, h] of [[1, 9], [5, 40], [33, PNG_BAND + 21]]) {
			it(`${w} x ${h}, ${alpha ? 'with transparency' : 'opaque'}`, async () => {
				const px = picture(w, h, alpha);
				const got = filtered(await encodePng(w, h, (y, n) => px.subarray(y * w * 4, (y + n) * w * 4)));
				expect(got.type).toBe(alpha ? 6 : 2);
				expect(got.rows).toEqual(oracle(px, w, h, alpha ? 4 : 3));
			});
		}
	}
});
