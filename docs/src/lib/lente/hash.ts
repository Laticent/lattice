// A pure, dependency-free SHA-256 over a UTF-8 string — so `approvalHash` is a synchronous pure
// function that gives the SAME digest in Node and the browser (no node:crypto, no async SubtleCrypto,
// no platform branch). The reader's eligibility check recomputes it, so it must be deterministic
// everywhere. Verified against the NIST vectors for "" and "abc" in ./hash.test.ts.

const K = [
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const KW = Int32Array.from(K);
const W = new Int32Array(64);
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
// One growable buffer for the UTF-8 bytes and the padding: a hash allocates nothing on the common path. Safe to share
// because a hash never re-enters itself.
let buf = new Uint8Array(4096);

/** The platform's encoder (every browser, Node, Deno), declared here so the standalone typecheck needs no DOM types. It
 *  writes a lone surrogate as U+FFFD, as `utf8Into` does; ./hash.test.ts holds both to node:crypto's digest. */
type Encoder = { encodeInto(src: string, dest: Uint8Array): { read: number; written: number } };
const native: Encoder | null = typeof (globalThis as { TextEncoder?: new () => Encoder }).TextEncoder === 'function' ? new (globalThis as unknown as { TextEncoder: new () => Encoder }).TextEncoder() : null;

/** `str`'s UTF-8 bytes into `buf` (grown first, to the most three bytes a UTF-16 unit can take), by the platform's encoder
 *  when there is one. Returns the byte count. */
function encode(str: string): number {
	const need = str.length * 3 + 72;
	if (buf.length < need) buf = new Uint8Array(Math.max(need, buf.length * 2));
	return native ? native.encodeInto(str, buf).written : utf8Into(str);
}

/** The fallback encoder's bytes for `str`, copied out: what ./hash.test.ts holds to the platform's. */
export function fallbackUtf8(str: string): Uint8Array {
	const need = str.length * 3 + 72;
	if (buf.length < need) buf = new Uint8Array(Math.max(need, buf.length * 2));
	return buf.slice(0, utf8Into(str));
}

/** UTF-8 encode `str` into `buf`, which `encode` has grown: the fallback where the platform has no encoder. A lone
 *  surrogate is U+FFFD, as TextEncoder writes it. Returns the byte count. */
function utf8Into(str: string): number {
	const b = buf;
	let n = 0;
	for (let i = 0; i < str.length; i++) {
		let c = str.charCodeAt(i);
		if (c < 0x80) b[n++] = c;
		else if (c < 0x800) {
			b[n++] = 0xc0 | (c >> 6);
			b[n++] = 0x80 | (c & 0x3f);
		} else if (c >= 0xd800 && c <= 0xdbff) {
			// high surrogate: only a valid low surrogate forms a pair; a lone one is U+FFFD (the maker-checker pass found
			// the `++i`-past-a-NaN collision the old check allowed).
			const c2 = str.charCodeAt(i + 1);
			if (c2 >= 0xdc00 && c2 <= 0xdfff) {
				i++;
				c = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
				b[n++] = 0xf0 | (c >> 18);
				b[n++] = 0x80 | ((c >> 12) & 0x3f);
				b[n++] = 0x80 | ((c >> 6) & 0x3f);
				b[n++] = 0x80 | (c & 0x3f);
			} else {
				b[n++] = 0xef;
				b[n++] = 0xbf;
				b[n++] = 0xbd;
			}
		} else if (c >= 0xdc00 && c <= 0xdfff) {
			b[n++] = 0xef; // lone low surrogate -> U+FFFD
			b[n++] = 0xbf;
			b[n++] = 0xbd;
		} else {
			b[n++] = 0xe0 | (c >> 12);
			b[n++] = 0x80 | ((c >> 6) & 0x3f);
			b[n++] = 0x80 | (c & 0x3f);
		}
	}
	return n;
}

/** SHA-256 of a string, returned as lowercase hex. Typed arrays and locals, no allocation per block: about seven times
 *  the old array-of-numbers version (Lente's approval check hashes every member on each read). */
export function sha256Hex(input: string): string {
	const len = encode(input);
	const b = buf;
	const bitLen = len * 8;
	let n = len;
	b[n++] = 0x80;
	while (n % 64 !== 56) b[n++] = 0;
	// 64-bit length, big-endian; the high word is 0 for any realistic deck size (as before: the low 32 bits of the bit count).
	b[n++] = 0;
	b[n++] = 0;
	b[n++] = 0;
	b[n++] = 0;
	b[n++] = (bitLen >>> 24) & 0xff;
	b[n++] = (bitLen >>> 16) & 0xff;
	b[n++] = (bitLen >>> 8) & 0xff;
	b[n++] = bitLen & 0xff;

	let h0 = 0x6a09e667 | 0;
	let h1 = 0xbb67ae85 | 0;
	let h2 = 0x3c6ef372 | 0;
	let h3 = 0xa54ff53a | 0;
	let h4 = 0x510e527f | 0;
	let h5 = 0x9b05688c | 0;
	let h6 = 0x1f83d9ab | 0;
	let h7 = 0x5be0cd19 | 0;
	const w = W;
	for (let off = 0; off < n; off += 64) {
		for (let i = 0; i < 16; i++) {
			const j = off + i * 4;
			w[i] = (b[j] << 24) | (b[j + 1] << 16) | (b[j + 2] << 8) | b[j + 3];
		}
		for (let i = 16; i < 64; i++) {
			const x = w[i - 15];
			const y = w[i - 2];
			const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
			const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
			w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
		}
		let a = h0;
		let bb = h1;
		let c = h2;
		let d = h3;
		let e = h4;
		let f = h5;
		let g = h6;
		let h = h7;
		for (let i = 0; i < 64; i++) {
			const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
			const ch = (e & f) ^ (~e & g);
			const t1 = (h + S1 + ch + KW[i] + w[i]) | 0;
			const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
			const maj = (a & bb) ^ (a & c) ^ (bb & c);
			const t2 = (S0 + maj) | 0;
			h = g;
			g = f;
			f = e;
			e = (d + t1) | 0;
			d = c;
			c = bb;
			bb = a;
			a = (t1 + t2) | 0;
		}
		h0 = (h0 + a) | 0;
		h1 = (h1 + bb) | 0;
		h2 = (h2 + c) | 0;
		h3 = (h3 + d) | 0;
		h4 = (h4 + e) | 0;
		h5 = (h5 + f) | 0;
		h6 = (h6 + g) | 0;
		h7 = (h7 + h) | 0;
	}
	let out = '';
	for (const x of [h0, h1, h2, h3, h4, h5, h6, h7]) out += HEX[(x >>> 24) & 0xff] + HEX[(x >>> 16) & 0xff] + HEX[(x >>> 8) & 0xff] + HEX[x & 0xff];
	return out;
}
