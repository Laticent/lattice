/**
 * lib/packages/image-fetch-shell.mjs — how the Studio reads a picture from another site without widening its own policy.
 *
 * The Studio's page carries the site's strict policy (docs/scripts/csp.mjs): it may load pictures from its own origin,
 * `data:` and `blob:` only, and fetch from a short list of named APIs. A deck can name a picture on any site, and the
 * author can choose to bring it in (the web-images strip, the Webpage export's "Embed pictures from other sites"). The
 * owner's ruling (2026-12-11, #3581: "i want now new infrastructure and i want things to be safe", then "Yes, hidden
 * frame") is that the page's policy stays strict and THIS frame does the fetch:
 *
 *   - It is a zero-size frame loaded from its own Lattice path, sandboxed with `allow-scripts` only, so it runs in an
 *     opaque origin: it cannot read the Studio's storage, cookies or DOM, and holds no token and no app data.
 *   - Its own policy (FETCH_CSP) runs one script, pinned by hash, and admits no picture, style, frame or form. Its
 *     `connect-src` is any web origin because a deck can name any site; WHICH sites it may contact is the page's
 *     consent, checked by the script on every request (the URL's origin must be one the page names).
 *   - It fetches with CORS, no credentials and no referrer. Where the site does not allow a cross-origin read, the
 *     fetch fails and the author is told to download the picture and drop it in: nothing proxies around a refusal.
 *   - It decodes the bytes and RE-ENCODES the pixels (PNG, or JPEG for a JPEG), so what reaches the Studio is a fresh
 *     picture from a canvas: no SVG script, no metadata, no polyglot. Then it posts the bytes to its parent.
 *
 * A dedicated Worker cannot do this: a worker started from a `blob:` URL inherits the page's policy, and one loaded
 * from the site's URL runs in the site's origin, beside the token the Drive sign-in will hold. An opaque frame does not.
 *
 * TWO ORIGIN GUARDS, as the code sandbox's shell has (sandbox-shell.mjs): the script acts only in an opaque document
 * (`self.origin === "null"`, which holds only in a frame sandboxed without `allow-same-origin`), and only on a message
 * from its parent sent by a page on the site's own origin (`e.origin === location.origin`: a sandboxed document's
 * `location` keeps the URL's origin). Framed anywhere else it fetches nothing. It answers only to that origin.
 */

/** The shell's file name, beside `lattice-runtime.js` in the versioned asset directory. */
export const IMAGE_FETCH_FILE = 'lattice-image-fetch.html';

/** The shell's hello, a request, and its answer. */
export const FETCH_READY = 'lattice-image-fetch-ready';
export const FETCH_REQUEST = 'lattice-image-fetch';
export const FETCH_RESULT = 'lattice-image-fetched';

/** The largest picture the frame decodes: 16,384 px on a side (canvas's limit in WebKit) and 40 megapixels (160 MB as
 *  RGBA, a little over a 48 MP phone photo's 4:3 frame). Read from the file's header before any decode. */
export const MAX_PICTURE_SIDE = 16384;
export const MAX_PICTURE_PIXELS = 40_000_000;

/** Why a fetch failed, for the page to say in words. `refused` covers a site that allows no cross-origin read and one
 *  that cannot be reached: a page cannot tell the two apart. */
export const FETCH_FAILURES = Object.freeze(['not-allowed', 'refused', 'timeout', 'http', 'not-image', 'too-large', 'undecodable', 'animated']);

/** The highest JPEG quality a redrawn copy is saved at: above it the file grows and the eye sees nothing more. */
export const MAX_JPEG_QUALITY = 0.92;

/** How far the size backstop may lower a JPEG copy's quality to keep it no larger than the file it came from. */
export const MIN_BACKSTOP_QUALITY = 0.8;

/**
 * A picture's size from its own header, BEFORE anything decodes it: a few hundred KB can declare 144 megapixels, which a
 * decode turns into half a gigabyte (found by the slice's checker). PNG, GIF, WebP (lossy, lossless, extended) and
 * JPEG (its first frame header); null for anything else. Serialized into the frame's script, so self-contained.
 * @param {Uint8Array} b
 * @returns {{ w: number, h: number } | null}
 */
export function pictureSize(b) {
	const u16 = (i) => (b[i] << 8) | b[i + 1];
	const u16le = (i) => b[i] | (b[i + 1] << 8);
	const u24le = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
	const u32 = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
	if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { w: u32(16), h: u32(20) };
	if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { w: u16le(6), h: u16le(8) };
	if (b.length > 30 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
		const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
		if (kind === 'VP8 ') return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff };
		if (kind === 'VP8L') return { w: 1 + (u16le(21) & 0x3fff), h: 1 + (((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)) & 0x3fff) };
		if (kind === 'VP8X') return { w: 1 + u24le(24), h: 1 + u24le(27) };
		return null;
	}
	if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
		let i = 2;
		while (i + 9 < b.length) {
			if (b[i] !== 0xff) return null;
			const m = b[i + 1];
			if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16(i + 7), h: u16(i + 5) };
			i += 2 + u16(i + 2);
		}
		return null;
	}
	return null;
}

/**
 * How a picture was encoded, read from its own bytes, so the redrawn copy keeps the source's kind and never exceeds its
 * quality (the owner's rule, 2026-12-12: save at min(source quality, 0.92); a lossless picture stays lossless; an
 * animated one is refused rather than cut to its first frame). Serialized into the frame's script, so self-contained.
 *  - JPEG: `quality` (0–1) estimated from its luminance quantization table against the standard (IJG) table, by sum,
 *    so the table's order does not matter; null for a 16-bit table or none.
 *  - GIF: `animated` when it holds more than one frame.
 *  - WebP: `lossless` for a VP8L picture, `alpha` and `animated` from the extended header's flags.
 * @param {Uint8Array} b
 * @returns {{ format: 'jpeg' | 'png' | 'gif' | 'webp' | null, quality: number | null, lossless: boolean, alpha: boolean, animated: boolean }}
 */
export function pictureEncoding(b) {
	const out = { format: null, quality: null, lossless: false, alpha: false, animated: false };
	const u16 = (i) => (b[i] << 8) | b[i + 1];
	const u32le = (i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
	if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
		out.format = 'png';
		out.lossless = true;
		return out;
	}
	if (b.length > 13 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
		out.format = 'gif';
		out.lossless = true;
		let i = 13;
		if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 0x07) + 1));
		const skipBlocks = (j) => {
			while (j < b.length && b[j] !== 0) j += b[j] + 1;
			return j + 1;
		};
		let frames = 0;
		while (i < b.length) {
			const tag = b[i];
			if (tag === 0x3b) break;
			if (tag === 0x21) {
				i = skipBlocks(i + 2);
			} else if (tag === 0x2c) {
				frames++;
				if (frames > 1) {
					out.animated = true;
					break;
				}
				const packed = b[i + 9];
				i += 10;
				if (packed & 0x80) i += 3 * (1 << ((packed & 0x07) + 1));
				i = skipBlocks(i + 1);
			} else break;
		}
		return out;
	}
	if (b.length > 20 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
		out.format = 'webp';
		const first = String.fromCharCode(b[12], b[13], b[14], b[15]);
		if (first === 'VP8L') out.lossless = true;
		if (first === 'VP8X') {
			out.alpha = (b[20] & 0x10) !== 0;
			out.animated = (b[20] & 0x02) !== 0;
			let i = 12;
			while (i + 8 <= b.length) {
				const tag = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
				const len = u32le(i + 4);
				if (tag === 'VP8L') out.lossless = true;
				i += 8 + len + (len & 1);
			}
		}
		return out;
	}
	if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
		out.format = 'jpeg';
		const STD = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
		let stdSum = 0;
		for (let k = 0; k < 64; k++) stdSum += STD[k];
		let i = 2;
		while (i + 4 < b.length && b[i] === 0xff) {
			const m = b[i + 1];
			const len = u16(i + 2);
			if (m === 0xda || m === 0xd9) break;
			if (m === 0xdb) {
				let j = i + 4;
				while (j < i + 2 + len) {
					if (b[j] >> 4 !== 0) break;
					if ((b[j] & 0x0f) === 0 && j + 65 <= b.length) {
						let sum = 0;
						for (let k = 0; k < 64; k++) sum += b[j + 1 + k];
						const scale = (sum * 100) / stdSum;
						const q = scale <= 100 ? (200 - scale) / 2 : 5000 / scale;
						// An all-ones table is quality 100 exactly (libjpeg clamps every entry to 1 there).
						out.quality = sum === 64 ? 1 : Math.max(0.01, Math.min(1, Math.round(q) / 100));
					}
					j += 65;
				}
			}
			i += 2 + len;
		}
		return out;
	}
	return out;
}

// The frame's script. Self-contained modern JS (every engine with a strict policy has it), serialized into the shell, so it can use nothing from this module.
function shellMain(READY, REQUEST, RESULT, MAX_SIDE, MAX_PIXELS, MAX_Q, MIN_Q, dims, encoding) {
	if (self.origin !== 'null' || window === parent) return;
	let SITE = location.origin;
	function answer(msg, transfer) {
		parent.postMessage(msg, SITE, transfer || []);
	}
	function allowed(url, origins) {
		try {
			let u = new URL(url);
			return (u.protocol === 'https:' || u.protocol === 'http:') && Array.isArray(origins) && origins.indexOf(u.origin) !== -1;
		} catch (_e) {
			return false;
		}
	}
	async function readCapped(res, max) {
		if (!res.body || !res.body.getReader) {
			let whole = new Uint8Array(await res.arrayBuffer());
			return whole.length > max ? null : whole;
		}
		let reader = res.body.getReader();
		let parts = [];
		let size = 0;
		for (;;) {
			let step = await reader.read();
			if (step.done) break;
			size += step.value.length;
			if (size > max) {
				try { reader.cancel(); } catch (_e) {}
				return null;
			}
			parts.push(step.value);
		}
		let out = new Uint8Array(size);
		let at = 0;
		for (let i = 0; i < parts.length; i++) {
			out.set(parts[i], at);
			at += parts[i].length;
		}
		return out;
	}
	async function run(d) {
		let fail = function (reason, detail) {
			return { t: RESULT, id: d.id, ok: false, reason: reason, detail: detail || '' };
		};
		if (!allowed(d.url, d.origins)) return fail('not-allowed');
		let max = typeof d.maxBytes === 'number' && d.maxBytes > 0 ? d.maxBytes : 8388608;
		let ctrl = new AbortController();
		let timer = setTimeout(function () { ctrl.abort(); }, typeof d.timeoutMs === 'number' ? d.timeoutMs : 20000);
		try {
			let res;
			try {
				res = await fetch(d.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: d.followRedirects ? 'follow' : 'error', signal: ctrl.signal });
			} catch (_e) {
				return fail(ctrl.signal.aborted ? 'timeout' : 'refused');
			}
			if (!res.ok) return fail('http', String(res.status));
			let type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
			if (!/^image\/[a-z0-9.+-]+$/.test(type)) return fail('not-image', type);
			if (Number(res.headers.get('content-length')) > max) return fail('too-large');
			let bytes = await readCapped(res, max);
			if (!bytes) return fail('too-large');
			const size = dims(bytes);
			if (!size) return fail('undecodable', 'not a PNG, JPEG, GIF or WebP');
			if (!size.w || !size.h || size.w > MAX_SIDE || size.h > MAX_SIDE || size.w * size.h > MAX_PIXELS) return fail('too-large', `${size.w}x${size.h}`);
			const enc = encoding(bytes);
			if (enc.animated) return fail('animated', enc.format || '');
			let bitmap;
			try {
				bitmap = await createImageBitmap(new Blob([bytes], { type: type }));
			} catch (_e) {
				return fail('undecodable');
			}
			let canvas = document.createElement('canvas');
			canvas.width = bitmap.width;
			canvas.height = bitmap.height;
			canvas.getContext('2d').drawImage(bitmap, 0, 0);
			if (bitmap.close) bitmap.close();
			// The copy keeps the source's kind: a lossy opaque picture stays lossy (JPEG); anything lossless or with transparency
			// stays lossless (PNG). A JPEG copy is saved at min(source quality, 0.92) and, as a backstop for an encoder whose
			// tables the estimate misreads, stepped down (never below MIN_Q) until it is no larger than the source.
			let lossy = enc.format === 'jpeg' || (enc.format === 'webp' && !enc.lossless && !enc.alpha);
			let outType = lossy ? 'image/jpeg' : 'image/png';
			let encode = function (q) { return new Promise(function (r) { canvas.toBlob(r, outType, q); }); };
			let blob;
			if (lossy) {
				let q = enc.quality ? Math.min(enc.quality, MAX_Q) : MAX_Q;
				blob = await encode(q);
				let steps = [0.88, 0.85, MIN_Q];
				for (let k = 0; blob && blob.size > bytes.length && k < steps.length; k++) {
					if (steps[k] >= q) continue;
					q = steps[k];
					blob = await encode(q);
				}
			} else blob = await encode(undefined);
			if (!blob) return fail('undecodable');
			let buffer = await blob.arrayBuffer();
			return { t: RESULT, id: d.id, ok: true, type: outType, width: canvas.width, height: canvas.height, buffer: buffer };
		} finally {
			clearTimeout(timer);
		}
	}
	addEventListener('message', function (e) {
		if (e.source !== parent || e.origin !== SITE) return;
		let d = e.data;
		if (!d || d.t !== REQUEST || typeof d.url !== 'string' || typeof d.id !== 'number') return;
		run(d).then(
			function (r) { answer(r, r.buffer ? [r.buffer] : []); },
			function () { answer({ t: RESULT, id: d.id, ok: false, reason: 'undecodable', detail: '' }); },
		);
	});
	answer({ t: READY });
}

/** The script the shell runs, as the exact text its policy hashes. */
export const FETCH_SCRIPT = `(${shellMain.toString()})(${JSON.stringify(FETCH_READY)},${JSON.stringify(FETCH_REQUEST)},${JSON.stringify(FETCH_RESULT)},${MAX_PICTURE_SIDE},${MAX_PICTURE_PIXELS},${MAX_JPEG_QUALITY},${MIN_BACKSTOP_QUALITY},${pictureSize.toString()},${pictureEncoding.toString()});`;

/**
 * The shell's own policy, given the hash of its script. Nothing loads but that script and the fetches it makes: no
 * picture element, style, font, frame, worker or form. `connect-src` names any https site because a deck may name any
 * site; the script admits only the origins the page sends with each request. `http:` only for a local test build
 * (`allowHttp`), whose stand-in sites are plain http: on the site itself, which is https, the browser would refuse an
 * http: fetch as mixed content anyway, so naming it there would widen the policy for nothing.
 * @param {string} scriptHash `'sha256-…'`
 * @param {{ allowHttp?: boolean }} [opts]
 */
export function fetchCsp(scriptHash, { allowHttp = false } = {}) {
	return [
		"default-src 'none'",
		`script-src ${scriptHash}`,
		allowHttp ? 'connect-src https: http:' : 'connect-src https:',
		"img-src 'none'",
		"style-src 'none'",
		"font-src 'none'",
		"media-src 'none'",
		"frame-src 'none'",
		"child-src 'none'",
		"worker-src 'none'",
		"object-src 'none'",
		"manifest-src 'none'",
		"form-action 'none'",
		"base-uri 'none'",
	].join('; ');
}

/**
 * The text of `lattice-image-fetch.html`, staged by docs/scripts/sync-playground-assets.mjs.
 * @param {(text: string) => string} sha256 the `'sha256-…'` source for a script's text
 * @param {{ allowHttp?: boolean }} [opts] see `fetchCsp`
 */
export function imageFetchShellHtml(sha256, opts = {}) {
	return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${fetchCsp(sha256(FETCH_SCRIPT), opts)}"><meta name="robots" content="noindex"></head><body><script>${FETCH_SCRIPT}</script></body></html>\n`;
}
