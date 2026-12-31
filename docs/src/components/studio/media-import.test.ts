// @vitest-environment node
// The PLAN half of the importer — pure. The decode/canvas half needs a real browser (jsdom has
// no image decoder, so a jsdom test would only confirm a stub); it is exercised on the real
// Studio, not here.
import { describe, expect, it } from 'vitest';
import { classifyMedia, encodeAtMostQuality, gifRefusal, JPEG_QUALITY_CAP, jpegTargetQuality, MAX_IMAGE_EDGE, mimeOf, planImage, pngGainsNothing, uniqueName } from './media-import';

describe('mimeOf', () => {
	it('trusts the browser’s type, else infers from the extension (iOS hands back HEIC with none)', () => {
		expect(mimeOf({ name: 'a.png', type: 'image/PNG' })).toBe('image/png');
		expect(mimeOf({ name: 'IMG_1.HEIC', type: '' })).toBe('image/heic');
		expect(mimeOf({ name: 'notes.txt', type: '' })).toBe('');
	});
});

describe('classifyMedia', () => {
	it('takes images and videos, refuses everything else', () => {
		expect(classifyMedia({ name: 'a.jpg', type: 'image/jpeg' })).toBe('image');
		expect(classifyMedia({ name: 'a.heic', type: '' })).toBe('image');
		expect(classifyMedia({ name: 'a.mp4', type: 'video/mp4' })).toBe('video');
		expect(classifyMedia({ name: 'clip.MOV', type: '' })).toBe('video');
		expect(classifyMedia({ name: 'a.pdf', type: 'application/pdf' })).toBeNull();
		expect(classifyMedia({ name: 'a.zip', type: '' })).toBeNull();
	});
});

describe('planImage', () => {
	it('always re-encodes a JPEG, even under the cap — that is what strips GPS from the bytes', () => {
		const p = planImage('image/jpeg', 1200, 800);
		expect(p).toMatchObject({ reencode: true, width: 1200, height: 800, mime: 'image/jpeg', downscaled: true });
	});
	it('turns HEIC into JPEG', () => {
		expect(planImage('image/heic', 4032, 3024)).toMatchObject({ reencode: true, mime: 'image/jpeg' });
	});
	it('caps the LONG edge and keeps the aspect, landscape and portrait', () => {
		const land = planImage('image/jpeg', 4032, 3024);
		expect(Math.max(land.width, land.height)).toBe(MAX_IMAGE_EDGE);
		expect(land.width / land.height).toBeCloseTo(4032 / 3024, 2);
		const port = planImage('image/jpeg', 3024, 4032);
		expect(port.height).toBe(MAX_IMAGE_EDGE);
		expect(port.width).toBeLessThan(port.height);
	});
	it('leaves a PNG or WebP under the cap untouched (screenshots and logos stay lossless)', () => {
		expect(planImage('image/png', 1920, 1080)).toMatchObject({ reencode: false, mime: 'image/png', downscaled: false });
		expect(planImage('image/webp', 800, 600).reencode).toBe(false);
	});
	it('downscales an oversized PNG in its own format so transparency survives', () => {
		expect(planImage('image/png', 6000, 3000)).toMatchObject({ reencode: true, mime: 'image/png', width: MAX_IMAGE_EDGE, height: 1280 });
	});
	it('plans a GIF as PNG like any type the Library does not keep (importImage refuses it first), and AVIF like a JPEG', () => {
		expect(planImage('image/gif', 900, 900)).toMatchObject({ reencode: true, mime: 'image/png' });
		expect(planImage('image/avif', 800, 600)).toMatchObject({ reencode: true, mime: 'image/jpeg' });
	});
	it('keeps a see-through AVIF or HEIC see-through: PNG, never JPEG', () => {
		for (const m of ['image/avif', 'image/heic']) expect(planImage(m, 6000, 3000, true), m).toMatchObject({ reencode: true, mime: 'image/png', width: MAX_IMAGE_EDGE });
	});
	it('re-encodes the spellings of JPEG that pickers report, so GPS never survives in `image/jpg`', () => {
		for (const m of ['image/jpg', 'image/pjpeg']) expect(planImage(m, 800, 600)).toMatchObject({ reencode: true, mime: 'image/jpeg' });
	});
	it('turns any type the Library does not store into a PNG, so a backup never has to drop one', () => {
		for (const m of ['image/bmp', 'image/tiff', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/x-whatever', 'image/svg+xml']) {
			expect(planImage(m, 400, 300), m).toMatchObject({ reencode: true, mime: 'image/png' });
		}
	});
	it('never produces a zero-size image from an extreme aspect', () => {
		const p = planImage('image/png', 20000, 3);
		expect(p.width).toBe(MAX_IMAGE_EDGE);
		expect(p.height).toBeGreaterThanOrEqual(1);
	});
});

describe('the picture policy', () => {
	it('writes a JPEG at its own quality, never above the cap, and at the cap when the source quality is unknown', () => {
		expect(JPEG_QUALITY_CAP).toBe(90);
		expect(jpegTargetQuality(75)).toBe(75);
		expect(jpegTargetQuality(98)).toBe(90);
		expect(jpegTargetQuality(null)).toBe(90);
	});
	// An encoder whose 0 to 1 setting reads back on its own scale: `scale(setting)` is the libjpeg quality its tables read as.
	const fakeEncoder = (scale: (setting: number) => number) => {
		const calls: number[] = [];
		const encode = async (setting: number) => {
			calls.push(setting);
			return new Blob([String(Math.min(100, Math.max(1, Math.round(scale(setting)))))]);
		};
		const read = async (b: Blob) => Number(await b.text());
		return { encode, read, calls };
	};
	it('encodes once where the setting is the libjpeg scale (Chromium, Firefox)', async () => {
		const f = fakeEncoder((s) => s * 100);
		expect(await f.read(await encodeAtMostQuality(f.encode, 90, f.read))).toBe(90);
		expect(f.calls).toEqual([0.9]);
	});
	it('searches down where the scale runs high, as Safari ImageIO does (0.9 read q96), and lands at or just under the target', async () => {
		const f = fakeEncoder((s) => s * 100 + 6);
		const q = await f.read(await encodeAtMostQuality(f.encode, 90, f.read));
		expect(q).toBeLessThanOrEqual(90);
		expect(q).toBeGreaterThanOrEqual(88);
		expect(f.calls.length).toBe(8);
	});
	it('holds a tight target too, and takes an unreadable quality as at the target', async () => {
		const high = fakeEncoder((s) => s * 100 + 15);
		expect(await high.read(await encodeAtMostQuality(high.encode, 60, high.read))).toBeLessThanOrEqual(60);
		const blind = { encode: async () => new Blob(['x']), read: async () => null };
		expect(await (await encodeAtMostQuality(blind.encode, 90, blind.read)).text()).toBe('x');
	});
	it('names the file and a way forward when it refuses a GIF', () => {
		expect(gifRefusal('party.gif')).toMatch(/^party\.gif is a GIF.*PNG.*MP4/);
	});
});

describe('uniqueName', () => {
	it('numbers a clash so a batch of IMG_0042 files cannot refuse each other', () => {
		expect(uniqueName('img', new Set())).toBe('img');
		expect(uniqueName('img', new Set(['img']))).toBe('img-2');
		expect(uniqueName('img', new Set(['img', 'img-2', 'img-3']))).toBe('img-4');
	});
});

describe('pngGainsNothing: PNG is offered only where it can keep something', () => {
	const file = (bytes: number[], name: string, type = '') => new File([new Uint8Array([...bytes, ...new Array(64).fill(0)])], name, { type });
	const JPEG = [0xff, 0xd8, 0xff, 0xe0];
	const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	const HEIC = [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63];
	it('says so for camera photos, by their bytes', async () => {
		expect(await pngGainsNothing([file(JPEG, 'a.jpg')])).toBe(true);
		expect(await pngGainsNothing([file(JPEG, 'a.jpg'), file(HEIC, 'b.heic')])).toBe(true);
		// The bytes decide, not the name: a JPEG named .png is still a photo.
		expect(await pngGainsNothing([file(JPEG, 'shot.png', 'image/png')])).toBe(true);
	});
	it('keeps PNG on offer for a PNG, or a batch with one in it, and for nothing picked', async () => {
		expect(await pngGainsNothing([file(PNG, 'screen.png')])).toBe(false);
		expect(await pngGainsNothing([file(JPEG, 'a.jpg'), file(PNG, 'logo.png')])).toBe(false);
		expect(await pngGainsNothing([])).toBe(false);
	});
});
