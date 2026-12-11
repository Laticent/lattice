// THE STUDIO'S PICTURE READER for the shared slide camera (lib/core/slide-camera.mjs `toDataUri`): a picture's address
// to a `data:` URI. Two callers: the exports (deck-export.js, memoized per export) and the slide map's posters
// (pool-capture.ts, unmemoized: a poster is one slide, and a memo kept between exports would hold megabytes of photos).
//
// It reads same-origin, `blob:` and `data:` addresses only. A web image outside the deck's allow-list is never fetched
// from the author's machine: the export's sweep has already swapped it for a placeholder, and a capture frame's policy
// refuses it, so a live tile never drew it either.

/** @param {Blob} blob @returns {Promise<string>} */
export function blobToDataUri(blob) {
	return new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(/** @type {string} */ (r.result));
		r.onerror = () => reject(r.error);
		r.readAsDataURL(blob);
	});
}

/** A picture's address to a data: URI, with no memo. Throws for a web address. @param {string} url */
export async function readDataUri(url) {
	if (url.startsWith('data:')) return url;
	if (!/^blob:/.test(url) && new URL(url, location.href).origin !== location.origin) throw new Error('web asset: not fetched');
	const r = await fetch(url);
	if (!r.ok) throw new Error(`image fetch ${r.status}`);
	return blobToDataUri(await r.blob());
}

const memo = new Map();
// Bounded by size, not by count: an iPhone photo is megabytes of base64, and the keys are one-off blob: URLs that never hit again after the export.
const MEMO_MAX_CHARS = 24_000_000;
let memoChars = 0;

/** Empty the export's memo: each export starts one. */
export function clearDataUriMemo() {
	memo.clear();
	memoChars = 0;
}

/** `readDataUri`, memoized for the length of one export (`clearDataUriMemo`). @param {string} url */
export async function studioDataUri(url) {
	if (url.startsWith('data:')) return url;
	if (memo.has(url)) return memo.get(url);
	const uri = await readDataUri(url);
	while (memo.size && memoChars + uri.length > MEMO_MAX_CHARS) {
		const [oldest, value] = memo.entries().next().value;
		memo.delete(oldest);
		memoChars -= value.length;
	}
	if (uri.length <= MEMO_MAX_CHARS) {
		memo.set(url, uri);
		memoChars += uri.length;
	}
	return uri;
}
