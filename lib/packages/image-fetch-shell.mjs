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
 *   - It takes only a PNG, JPEG or WebP, read from the bytes, never the site's header: no SVG, and no GIF from any
 *     source (the owner's call, 2026-12-12). It measures the picture from its header BEFORE anything decodes it (a
 *     decompression bomb is refused unread), proves the bytes decode, and posts the ORIGINAL bytes to its parent.
 *   - It does not re-encode (the owner's call, 2026-12-12: one picture policy, not a second encoder in front of it). A
 *     redraw cost a generation of quality and could only grow a well-compressed file, and it bypassed `images: original`.
 *     The bytes go where a dropped file goes: the Library importer cuts metadata with lastra's keep-list cleaner, which
 *     copies only the blocks a picture needs to be drawn (so no metadata and no polyglot payload survives), and an
 *     export applies the one policy (lib/core/image-policy.js); the Webpage export cleans every `data:image` it embeds.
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
export const FETCH_FAILURES = Object.freeze(['not-allowed', 'refused', 'timeout', 'http', 'not-image', 'too-large', 'undecodable', 'gif']);

/**
 * A picture's size from its own header, BEFORE anything decodes it: a few hundred KB can declare 144 megapixels, which a
 * decode turns into half a gigabyte (found by the slice's checker). PNG, GIF, WebP (lossy, lossless, extended) and
 * JPEG (its first frame header); null for anything else. Serialized into the frame's script, so self-contained.
 * @param {Uint8Array} b
 * @returns {{ w: number, h: number, format: 'png' | 'gif' | 'webp' | 'jpeg' } | null}
 */
export function pictureSize(b) {
	const u16 = (i) => (b[i] << 8) | b[i + 1];
	const u16le = (i) => b[i] | (b[i + 1] << 8);
	const u24le = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
	const u32 = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
	if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { w: u32(16), h: u32(20), format: 'png' };
	if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { w: u16le(6), h: u16le(8), format: 'gif' };
	if (b.length > 30 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
		const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
		if (kind === 'VP8 ') return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff, format: 'webp' };
		if (kind === 'VP8L') return { w: 1 + (u16le(21) & 0x3fff), h: 1 + (((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)) & 0x3fff), format: 'webp' };
		if (kind === 'VP8X') return { w: 1 + u24le(24), h: 1 + u24le(27), format: 'webp' };
		return null;
	}
	if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
		let i = 2;
		while (i + 9 < b.length) {
			if (b[i] !== 0xff) return null;
			const m = b[i + 1];
			if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16(i + 7), h: u16(i + 5), format: 'jpeg' };
			i += 2 + u16(i + 2);
		}
		return null;
	}
	return null;
}

// The frame's script. Self-contained modern JS (every engine with a strict policy has it), serialized into the shell, so it can use nothing from this module.
function shellMain(READY, REQUEST, RESULT, MAX_SIDE, MAX_PIXELS, dims) {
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
			// GIF is refused from every source (the owner's call, 2026-12-12): no animation, and nothing a modern format lacks.
			if (size.format === 'gif') return fail('gif');
			// The bytes decide the type, not the site's header. A test decode proves they are the picture they say; the page
			// gets the ORIGINAL bytes, not a re-encode, and its importer treats them exactly as a dropped file (metadata cut
			// losslessly, size and quality by the one picture policy), so a web picture loses nothing a dropped one keeps.
			let mime = size.format === 'png' ? 'image/png' : size.format === 'webp' ? 'image/webp' : 'image/jpeg';
			let bitmap;
			try {
				bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
			} catch (_e) {
				return fail('undecodable');
			}
			let width = bitmap.width;
			let height = bitmap.height;
			if (bitmap.close) bitmap.close();
			let buffer = bytes.buffer.byteLength === bytes.length ? bytes.buffer : bytes.slice().buffer;
			return { t: RESULT, id: d.id, ok: true, type: mime, width: width, height: height, buffer: buffer };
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
export const FETCH_SCRIPT = `(${shellMain.toString()})(${JSON.stringify(FETCH_READY)},${JSON.stringify(FETCH_REQUEST)},${JSON.stringify(FETCH_RESULT)},${MAX_PICTURE_SIDE},${MAX_PICTURE_PIXELS},${pictureSize.toString()});`;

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
