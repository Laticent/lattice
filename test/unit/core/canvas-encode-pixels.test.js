// `encodePixels` (lib/core/canvas-encode.mjs), what the Studio's encode workers run on the pixels they are sent, writes the
// file `encodeCanvas` writes from the canvas those pixels came off, without making a canvas: the main-thread fallback and the
// command line write through `encodeCanvas`, and a slide's picture must not depend on which of them ran.
const test = require('node:test');
const assert = require('node:assert/strict');

const W = 37;
const H = 150; // three PNG bands, the last a short one
function pixels(alpha) {
	const px = new Uint8ClampedArray(W * H * 4);
	for (let i = 0; i < W * H; i++) {
		const x = i % W;
		const y = (i / W) | 0;
		px.set([x * 7, (y * 3) ^ x, (x * y) & 255, alpha && x + y > 100 ? 40 + (y % 200) : 255], i * 4);
	}
	return px;
}
// A canvas that holds `px`: a scratch one takes the band last drawn onto it, as `encodeCanvas` reads a canvas.
function canvasOf(px) {
	const doc = {
		createElement() {
			let band = px;
			return { width: 0, height: 0, getContext: () => ({ clearRect() {}, drawImage: (_c, _x, y, w, h) => (band = px.slice(y * w * 4, (y + h) * w * 4)), getImageData: () => ({ data: band }) }) };
		},
	};
	return { width: W, height: H, ownerDocument: doc, getContext: () => ({ getImageData: () => ({ data: px }) }) };
}

for (const alpha of [false, true]) {
	for (const format of [{ type: 'png' }, { type: 'jpeg', quality: 90 }]) {
		test(`${format.type}, ${alpha ? 'with transparency' : 'opaque'}: the bytes the canvas path writes, and no canvas made`, async () => {
			const { encodeCanvas, encodePixels } = await import('../../../lib/core/canvas-encode.mjs');
			const px = pixels(alpha);
			const want = await encodeCanvas(canvasOf(px), format);
			// Node has no OffscreenCanvas and no document, so a canvas in `encodePixels` would throw here.
			const got = await encodePixels(px, W, H, format);
			assert.ok(Buffer.from(got).equals(Buffer.from(want)));
		});
	}
}

test('a format with no shared writer is refused, not written as something else', async () => {
	const { encodePixels } = await import('../../../lib/core/canvas-encode.mjs');
	await assert.rejects(encodePixels(pixels(false), W, H, { type: 'webp' }), /no shared writer for webp/);
});
