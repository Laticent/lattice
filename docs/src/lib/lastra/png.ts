/**
 * png — the PNG writer, and a PNG's own compressed pixels for a PDF.
 *
 * WRITER. A browser's `canvas.toBlob('image/png')` compresses lightly (a 52-slide deck came out 40% larger than Chrome's own
 * screenshot encoder wrote it). `encodePng` writes the same pixels with a per-row adaptive filter and the platform's deflate
 * (`CompressionStream`, which every target browser and Node 18+ have: a platform API, not a dependency): opaque pictures as
 * 8-bit RGB (3 bytes a pixel, which a PDF can carry as it is, see `rgbPngIdat`), pictures with transparency as RGBA. It reads
 * the pixels a band at a time through `readRows`, so it never holds the whole picture.
 *
 * IDAT. An 8-bit RGB, non-interlaced PNG is a zlib stream of scanlines each led by its filter byte, and a PDF reads exactly
 * that under `/FlateDecode` with `/Predictor 15`. So a PDF writer can carry the PNG's compressed bytes as they are instead of
 * decoding and compressing them again (Feybon's PDF export and printed sheet both do: 51 s of a 50-slide print went to that
 * round trip). Any other PNG (alpha, a palette, 16-bit, interlaced) answers null.
 */

import type { Pixels } from './resize.js';

/** Reads rows `y0` to `y0 + rows - 1` of the picture: `rows * width * 4` RGBA bytes. */
export type PngRowReader = (y0: number, rows: number) => Pixels;

// The slice of the platform's CompressionStream this uses, written out so the library needs neither the DOM's types nor
// Node's: the stream is found on globalThis at run time.
interface DeflateStream {
	writable: { getWriter(): { write(chunk: Uint8Array): Promise<void>; close(): Promise<void>; abort(reason?: unknown): Promise<void> } };
	readable: { getReader(): { read(): Promise<{ done: true; value?: undefined } | { done: false; value: Uint8Array }> } };
}
type DeflateCtor = new (format: 'deflate') => DeflateStream;

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();
export function crc32(bytes: ArrayLike<number>, start = 0, end = bytes.length): number {
	let c = 0xffffffff;
	for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

/** A filtered byte's distance from zero, read as signed: what the filter search adds up. */
const ABS = Uint8Array.from({ length: 256 }, (_, i) => (i < 128 ? i : 256 - i));

/** The PNG Paeth predictor: whichever of left, up and up-left is nearest to `a + b - c`, in that order on a tie. */
function paeth(a: number, b: number, c: number): number {
	const pa = Math.abs(b - c);
	const pb = Math.abs(a - c);
	const pc = Math.abs(a + b - c - c);
	return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Rows read, filtered and deflated at a time: the encoder holds a band, never the whole picture (a 4K slide is 33 MB of pixels). */
export const PNG_BAND = 64;

/**
 * PNG bytes for a picture `width` x `height`, its RGBA rows read through `readRows`, a band of `PNG_BAND` rows at a time.
 * Opaque pixels write an RGB file; one pixel that is not fully opaque ends that attempt and the rows are read again for RGBA.
 * `fast`: the Sub filter on every row, no search: about 3x quicker and larger, for test suites that write hundreds.
 * Throws a TypeError where the platform has no `CompressionStream` (Safari before 16.4): the host then keeps its own encoder.
 */
export async function encodePng(width: number, height: number, readRows: PngRowReader, { fast = false }: { fast?: boolean } = {}): Promise<Uint8Array> {
	const Deflate = (globalThis as { CompressionStream?: DeflateCtor }).CompressionStream;
	if (typeof Deflate !== 'function') throw new TypeError('png: this platform has no CompressionStream');
	const W = width;
	const H = height;
	// Opaque first (nearly every slide): one pass over the pixels. A pixel with alpha found on the way ends that attempt and the RGBA one starts.
	const attempt = async (opaque: boolean): Promise<Uint8Array | null> => {
		const bpp = opaque ? 3 : 4;
		const stride = W * bpp;
		const sink = deflateSink(Deflate);
		// Both rows carry one pixel of zeros in front, so the first pixel reads its left neighbors like any other.
		const end = bpp + stride;
		let row = new Uint8Array(end);
		let up = new Uint8Array(end);
		for (let y0 = 0; y0 < H; y0 += PNG_BAND) {
			const rows = Math.min(PNG_BAND, H - y0);
			const d = readRows(y0, rows);
			const out = new Uint8Array((stride + 1) * rows);
			for (let r = 0; r < rows; r++) {
				if (opaque) {
					for (let i = r * W * 4, o = bpp, stop = i + W * 4; i < stop; i += 4) {
						if (d[i + 3] !== 255) {
							sink.abort();
							return null;
						}
						row[o++] = d[i];
						row[o++] = d[i + 1];
						row[o++] = d[i + 2];
					}
				} else row.set(d.subarray(r * stride, (r + 1) * stride), bpp);
				let at = r * (stride + 1);
				// Pick the filter with the smallest sum of absolute (signed) residuals, the lowest number on a tie, all five in ONE pass.
				// `fast`: Sub for every row, no search: about 3x quicker and larger, for the test suites that render hundreds of decks.
				let best = 1;
				if (!fast) {
					// A row the same as the one above (62% of the rows of nine gallery slides) needs no search: Up leaves nothing, and only a
					// row of zeros ties with it, on None. `out` starts as zeros, so the filter's number is all there is to write.
					let x = bpp;
					let ink = 0;
					while (x < end && row[x] === up[x]) ink |= row[x++];
					if (x === end) {
						out[at] = ink ? 2 : 0;
						continue;
					}
					let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
					for (x = bpp; x < end; x++) {
						const v = row[x];
						const a = row[x - bpp];
						const b = up[x];
						const c = up[x - bpp];
						s0 += ABS[v];
						s1 += ABS[(v - a) & 0xff];
						s2 += ABS[(v - b) & 0xff];
						s3 += ABS[(v - ((a + b) >> 1)) & 0xff];
						s4 += ABS[(v - paeth(a, b, c)) & 0xff];
					}
					let bestSum = s0;
					best = 0;
					if (s1 < bestSum) { bestSum = s1; best = 1; }
					if (s2 < bestSum) { bestSum = s2; best = 2; }
					if (s3 < bestSum) { bestSum = s3; best = 3; }
					if (s4 < bestSum) best = 4;
				}
				out[at++] = best;
				if (best === 0) out.set(row.subarray(bpp), at);
				else if (best === 1) for (let x = bpp; x < end; x++) out[at++] = row[x] - row[x - bpp];
				else if (best === 2) for (let x = bpp; x < end; x++) out[at++] = row[x] - up[x];
				else if (best === 3) for (let x = bpp; x < end; x++) out[at++] = row[x] - ((row[x - bpp] + up[x]) >> 1);
				else for (let x = bpp; x < end; x++) out[at++] = row[x] - paeth(row[x - bpp], up[x], up[x - bpp]);
				const t = up;
				up = row;
				row = t;
			}
			await sink.write(out);
		}
		return pngFile(W, H, opaque ? 2 : 6, [], await sink.finish());
	};
	return (await attempt(true)) ?? ((await attempt(false)) as Uint8Array);
}

/**
 * A deflate stream whose output is read while it is written, so a full pipe never stalls the writer: `write` a band,
 * `finish` for the whole zlib stream, or `abort` an attempt that will not be used.
 */
function deflateSink(Deflate: DeflateCtor) {
	const cs = new Deflate('deflate');
	const writer = cs.writable.getWriter();
	const pieces: Uint8Array[] = [];
	const reading = (async () => {
		const r = cs.readable.getReader();
		for (;;) {
			const { done, value } = await r.read();
			if (done) return;
			pieces.push(value);
		}
	})();
	return {
		write: (bytes: Uint8Array) => writer.write(bytes),
		abort() {
			writer.abort().catch(() => {});
			reading.catch(() => {});
		},
		async finish(): Promise<Uint8Array> {
			await writer.close();
			await reading;
			return concat(pieces);
		},
	};
}

/** One PNG chunk: length, type, data, CRC. */
function chunk(type: string, data: Uint8Array): Uint8Array {
	const b = new Uint8Array(12 + data.length);
	const dv = new DataView(b.buffer);
	dv.setUint32(0, data.length);
	for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
	b.set(data, 8);
	dv.setUint32(8 + data.length, crc32(b, 4, 8 + data.length));
	return b;
}

/** A whole 8-bit PNG file: signature, IHDR (`colorType` 2 RGB, 3 palette, 6 RGBA), any `extra` chunks, the IDAT, IEND. */
function pngFile(W: number, H: number, colorType: number, extra: Uint8Array[], idat: Uint8Array): Uint8Array {
	const ihdr = new Uint8Array(13);
	const dv = new DataView(ihdr.buffer);
	dv.setUint32(0, W);
	dv.setUint32(4, H);
	ihdr[8] = 8;
	ihdr[9] = colorType;
	return concat([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))]);
}

/** The pieces, end to end, in one array. */
function concat(parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	for (let i = 0, at = 0; i < parts.length; at += parts[i++].length) out.set(parts[i], at);
	return out;
}

/** Reads rows `y0` to `y0 + rows - 1` of a palette picture: `rows * width` palette indices, one byte a pixel. */
export type IndexRowReader = (y0: number, rows: number) => Uint8Array;

/**
 * PNG bytes for an 8-bit PALETTE picture: `palette` is up to 256 RGB triples (`3 * n` bytes), and `readRows` hands back
 * one palette index a pixel, a band of `PNG_BAND` rows at a time. Every row uses filter 0 (None), which suits a palette
 * picture, whose neighboring index bytes do not predict each other; deflate finds the repeats. A picture that has few
 * colors but fine detail (a dithered glow: 86-124 colors, a pattern that repeats every 8 rows) is 20-40x smaller this way
 * than as RGB. `alpha` (optional, one byte for each of the first palette entries) writes a tRNS chunk: a palette with
 * transparency, which a dithered fade of one ink over a layer below needs. Throws a TypeError where the platform has no
 * `CompressionStream`, like `encodePng`.
 */
export async function encodeIndexedPng(width: number, height: number, palette: Uint8Array, readRows: IndexRowReader, { alpha }: { alpha?: Uint8Array } = {}): Promise<Uint8Array> {
	const Deflate = (globalThis as { CompressionStream?: DeflateCtor }).CompressionStream;
	if (typeof Deflate !== 'function') throw new TypeError('png: this platform has no CompressionStream');
	if (palette.length === 0 || palette.length % 3 !== 0 || palette.length > 768) throw new RangeError(`png: a palette is 3 to 768 bytes in steps of 3, not ${palette.length}`);
	const colors = palette.length / 3;
	if (alpha && (alpha.length === 0 || alpha.length > colors)) throw new RangeError(`png: ${alpha.length} alpha values for a ${colors}-color palette`);
	const sink = deflateSink(Deflate);
	for (let y0 = 0; y0 < height; y0 += PNG_BAND) {
		const rows = Math.min(PNG_BAND, height - y0);
		const d = readRows(y0, rows);
		const out = new Uint8Array((width + 1) * rows);
		for (let r = 0; r < rows; r++) {
			const row = d.subarray(r * width, (r + 1) * width);
			for (let x = 0; x < width; x++) if (row[x] >= colors) {
				sink.abort();
				throw new RangeError(`png: index ${row[x]} at (${x}, ${y0 + r}) is past the ${colors}-color palette`);
			}
			out.set(row, r * (width + 1) + 1);
		}
		await sink.write(out);
	}
	return pngFile(width, height, 3, alpha ? [chunk('PLTE', palette), chunk('tRNS', alpha)] : [chunk('PLTE', palette)], await sink.finish());
}

/**
 * An 8-bit RGB, non-interlaced PNG's size and its concatenated IDAT bytes (the zlib stream), or null for any other PNG
 * or anything that is not one.
 */
export function rgbPngIdat(bytes: Uint8Array): { width: number; height: number; data: Uint8Array } | null {
	const u32 = (o: number) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
	const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	if (!bytes || bytes.length < 33 || SIG.some((b, i) => bytes[i] !== b)) return null;
	const width = u32(16);
	const height = u32(20);
	// Bit depth 8, color type 2 (RGB), deflate, adaptive filtering, no interlace.
	if (bytes[24] !== 8 || bytes[25] !== 2 || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0) return null;
	const parts: Uint8Array[] = [];
	let len = 0;
	for (let at = 8; at + 8 <= bytes.length; ) {
		const n = u32(at);
		const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
		if (type === 'IDAT') {
			parts.push(bytes.subarray(at + 8, at + 8 + n));
			len += n;
		}
		if (type === 'IEND') break;
		at += 12 + n;
	}
	if (!len) return null;
	const data = new Uint8Array(len);
	let o = 0;
	for (const p of parts) {
		data.set(p, o);
		o += p.length;
	}
	return { width, height, data };
}
