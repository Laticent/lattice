import { describe, expect, it } from 'vitest';
import { allowedPixels, PIXEL_SLACK, pixelsOff, withinSlack } from './pixel-slack.mjs';

const image = (width, height, fill = 0) => ({ width, height, data: new Uint8Array(width * height * 4).fill(fill) });
/** A copy of `img` with its first `n` pixels changed in one channel. */
const changed = (img, n) => {
	const out = { ...img, data: img.data.slice() };
	for (let i = 0; i < n; i++) out.data[i * 4] ^= 1;
	return out;
};

describe('the home bake pixel slack', () => {
	it('allows 92 pixels of a 1280x720 slide (0.01%)', () => {
		expect(PIXEL_SLACK).toBe(0.0001);
		expect(allowedPixels(1280, 720)).toBe(92);
	});

	it('counts each differing pixel once, whichever channel moved', () => {
		const a = image(4, 4);
		const b = { ...a, data: a.data.slice() };
		b.data[0] = 9; // red of pixel 0
		b.data[3] = 9; // alpha of pixel 0: the same pixel
		b.data[7] = 9; // alpha of pixel 1
		expect(pixelsOff(a, b)).toBe(2);
		expect(pixelsOff(a, a)).toBe(0);
	});

	it('passes the macOS runner’s one stray pixel, and up to the slack', () => {
		const a = image(1280, 720);
		expect(withinSlack(pixelsOff(a, changed(a, 1)), 1280, 720)).toBe(true);
		expect(withinSlack(pixelsOff(a, changed(a, 92)), 1280, 720)).toBe(true);
	});

	it('fails one pixel past the slack, and a real drift (7,086 pixels, close-0 without its token step)', () => {
		const a = image(1280, 720);
		expect(withinSlack(pixelsOff(a, changed(a, 93)), 1280, 720)).toBe(false);
		expect(withinSlack(pixelsOff(a, changed(a, 7086)), 1280, 720)).toBe(false);
	});

	it('fails two sizes, whatever the slack', () => {
		expect(pixelsOff(image(1280, 720), image(1280, 719))).toBe(-1);
		expect(withinSlack(-1, 1280, 720)).toBe(false);
	});
});
