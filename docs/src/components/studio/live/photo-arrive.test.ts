// @vitest-environment node
import { encodeJpeg } from '@laticent/lastra';
import { describe, expect, it } from 'vitest';
import { png, pngChunk, webp } from '../test-images';
import { checkArrived, fingerprint } from './photo-arrive';
import { MAX_SENT_BYTES, SENT_EDGE } from './photo-limits';

const bytes = (b: Uint8Array) => new Uint8Array(b);
const ascii = (s: string) => new TextEncoder().encode(s);
const arrives = async (b: Uint8Array) => checkArrived(bytes(b), await fingerprint(bytes(b)));
/** A PNG whose header says it is `w` by `h`. */
const sized = (w: number, h: number) => {
	const b = bytes(png(1));
	new DataView(b.buffer).setUint32(16, w);
	new DataView(b.buffer).setUint32(20, h);
	return b;
};

describe('a photo from somebody else', () => {
	it('is taken when it is a JPEG, a PNG or a WebP, whatever it was said to be', async () => {
		expect(await arrives(encodeJpeg(new Uint8Array(20 * 10 * 4).fill(200), 20, 10, 80))).toMatchObject({ mime: 'image/jpeg', width: 20, height: 10 });
		expect((await arrives(png(1)))?.mime).toBe('image/png');
		expect((await arrives(webp(1)))?.mime).toBe('image/webp');
	});

	it('is refused when it is not the one that was announced', async () => {
		expect(await checkArrived(bytes(png(2)), await fingerprint(bytes(png(1))))).toBeNull();
	});

	it('is refused when it is an SVG, a page, a video or nothing at all', async () => {
		for (const b of [ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), ascii('<!doctype html><script>alert(1)</script>'), new Uint8Array([0, 0, 0, 24, ...ascii('ftypisom'), 0, 0, 0, 0]), new Uint8Array()]) expect(await arrives(b)).toBeNull();
	});

	it('is refused when it is cut short, too heavy, or would unpack to more than a slide needs', async () => {
		expect(await arrives(png(1).subarray(0, 40))).toBeNull();
		const heavy = new Uint8Array(MAX_SENT_BYTES + 1);
		heavy.set(png(1));
		expect(await arrives(heavy.subarray(0, MAX_SENT_BYTES))).not.toBeNull();
		expect(await arrives(heavy)).toBeNull();
		expect(await arrives(sized(SENT_EDGE + 1, 10))).toBeNull();
		expect(await arrives(sized(10, 60_000))).toBeNull();
	});

	it('loses what it says about its maker', async () => {
		const got = await arrives(png(1, [pngChunk('tEXt', [...ascii('k\0GPS 52.1 4.3')])]));
		expect(got).not.toBeNull();
		expect(new TextDecoder('latin1').decode(await got?.blob.arrayBuffer())).not.toContain('GPS');
	});
});
