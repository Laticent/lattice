import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_JPEG_QUALITY, MIN_BACKSTOP_QUALITY, pictureEncoding } from '../../../lib/packages/image-fetch-shell.mjs';

// The redrawn copy keeps the source's kind and never exceeds its quality (the owner's rule, 2026-12-12): these pin how
// the frame reads a picture's encoding from its own bytes, before anything decodes it.

const STD = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];

/** libjpeg's quality scaling (jcparam.c `jpeg_quality_scaling` and `jpeg_add_quant_table`), the tables most encoders write. */
function ijgTable(quality) {
	const scale = quality < 50 ? Math.floor(5000 / quality) : 200 - quality * 2;
	return STD.map((v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

/** A JPEG head: SOI, one DQT (8-bit luminance table, id 0), then SOS. Enough for the reader, which stops at SOS. */
function jpegWith(table, precision = 0) {
	const body = precision ? [0x10, ...table.flatMap((v) => [0, v])] : [0x00, ...table];
	const len = body.length + 2;
	return new Uint8Array([0xff, 0xd8, 0xff, 0xdb, len >> 8, len & 0xff, ...body, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]);
}

const riff = (fourcc, payload, flags = 0) => {
	const head = [...'RIFF'].map((c) => c.charCodeAt(0));
	const chunk = fourcc === 'VP8X' ? [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0] : payload;
	const bytes = [...head, 0, 0, 0, 0, ...[...'WEBP'].map((c) => c.charCodeAt(0)), ...[...fourcc].map((c) => c.charCodeAt(0)), chunk.length, 0, 0, 0, ...chunk];
	return new Uint8Array([...bytes, ...new Array(16).fill(0)]);
};

/** A GIF with `frames` 1×1 frames, no color tables. */
function gif(frames) {
	const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x00, 0, 0];
	const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00];
	return new Uint8Array([...head, ...Array.from({ length: frames }, () => frame).flat(), 0x3b]);
}

test('a JPEG reports the quality it was saved at, read from its quantization table', () => {
	for (const q of [40, 60, 75, 82, 85, 90, 92, 95, 100]) {
		const got = pictureEncoding(jpegWith(ijgTable(q)));
		assert.equal(got.format, 'jpeg');
		assert.ok(Math.abs(got.quality - q / 100) <= 0.01, `quality ${q}: read ${got.quality}`);
	}
	assert.equal(pictureEncoding(jpegWith(ijgTable(80), 1)).quality, null, 'a 16-bit table is not guessed at');
});

test('the copy is saved at min(source quality, 0.92), and the backstop stops at 0.8', () => {
	assert.equal(MAX_JPEG_QUALITY, 0.92);
	assert.equal(MIN_BACKSTOP_QUALITY, 0.8);
	const saveAt = (q) => Math.min(pictureEncoding(jpegWith(ijgTable(q))).quality, MAX_JPEG_QUALITY);
	assert.equal(saveAt(75), 0.75, 'a typical web JPEG keeps its own quality, not 0.92');
	assert.equal(saveAt(98), 0.92, 'a high-quality JPEG is saved at 0.92, which is smaller');
});

test('an animated GIF or WebP is named, so the frame refuses it instead of keeping one frame', () => {
	assert.deepEqual([pictureEncoding(gif(1)).animated, pictureEncoding(gif(1)).lossless], [false, true]);
	assert.equal(pictureEncoding(gif(2)).animated, true);
	assert.equal(pictureEncoding(riff('VP8X', null, 0x02)).animated, true);
});

test('a lossless or transparent picture is reported as such, so its copy stays lossless', () => {
	const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
	assert.deepEqual([pictureEncoding(png).format, pictureEncoding(png).lossless], ['png', true]);
	assert.equal(pictureEncoding(riff('VP8L', [0x2f, 0, 0, 0, 0])).lossless, true);
	const lossy = pictureEncoding(riff('VP8 ', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
	assert.deepEqual([lossy.format, lossy.lossless, lossy.alpha], ['webp', false, false]);
	assert.equal(pictureEncoding(riff('VP8X', null, 0x10)).alpha, true);
	assert.equal(pictureEncoding(new Uint8Array([1, 2, 3, 4, 5])).format, null);
});
