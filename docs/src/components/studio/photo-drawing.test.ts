// @vitest-environment jsdom
// What Compose draws a photo from (./photo-drawing.ts): the original until a big enough copy is decoded, then the copy. The
// copies come from the real cache with its worker stubbed; the observers are stubbed so the test says when a box is near and how wide.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as scale from '@/lib/preview-image-scale';
import { drawPhoto } from './photo-drawing';

const PHOTO = `blob:${location.origin}/photo`;
let posted: { id: number; url: string; tier: number }[] = [];
let worker: { onmessage: ((e: MessageEvent) => void) | null } | null = null;
let near: () => void = () => {};
let watching = 0;
let root: unknown;
let pinch: EventTarget & { scale: number };
let sized: (width: number) => void = () => {};
let decode: () => Promise<void> = async () => {};
let slot: HTMLElement;
let stop: () => void = () => {};

const settle = async () => {
	for (let i = 0; i < 10; i++) await Promise.resolve();
};
const src = () => slot.querySelector('img')?.getAttribute('src');
/** The worker answers its latest job with a copy. */
const land = async () => {
	const job = posted.at(-1);
	worker?.onmessage?.({ data: { id: job?.id, blob: new Blob(['x']), width: job?.tier, height: 480, ow: 4032, oh: 3024 } } as MessageEvent);
	await settle();
};
const open = async (url = PHOTO) => {
	stop = drawPhoto(slot, url, 'A harbor', null);
	near();
	await vi.dynamicImportSettled();
	await settle();
};

beforeEach(() => {
	posted = [];
	decode = async () => {};
	pinch = Object.assign(new EventTarget(), { scale: 1 });
	vi.stubGlobal('visualViewport', pinch);
	slot = document.createElement('button');
	vi.stubGlobal('devicePixelRatio', 3);
	vi.stubGlobal('Worker', class {
		onmessage = null;
		constructor() {
			worker = this;
		}
		postMessage(job: (typeof posted)[number]) {
			posted.push(job);
		}
		terminate() {}
	});
	vi.stubGlobal('createImageBitmap', () => {});
	vi.stubGlobal('OffscreenCanvas', class {});
	vi.stubGlobal('IntersectionObserver', class {
		constructor(cb: (e: { isIntersecting: boolean }[]) => void, options: IntersectionObserverInit) {
			near = () => cb([{ isIntersecting: true }]);
			root = options.root;
		}
		observe() {
			watching++;
		}
		disconnect() {
			watching = 0;
		}
	});
	vi.stubGlobal('ResizeObserver', class {
		constructor(cb: (e: { contentRect: { width: number } }[]) => void) {
			sized = (width) => cb([{ contentRect: { width } }]);
		}
		observe() {}
		unobserve() {}
		disconnect() {}
	});
	let n = 0;
	URL.createObjectURL = vi.fn(() => `blob:${location.origin}/copy-${++n}`);
	URL.revokeObjectURL = vi.fn();
	HTMLImageElement.prototype.decode = () => decode();
	scale.reset();
});
afterEach(() => {
	stop();
	scale.reset();
	vi.unstubAllGlobals();
});

describe('a photo in Compose', () => {
	it('asks for nothing until it is near the view, then for a copy that covers its box in real pixels', async () => {
		stop = drawPhoto(slot, PHOTO, 'A harbor', null);
		expect(src()).toBe(PHOTO);
		expect(posted).toEqual([]);
		near();
		await vi.dynamicImportSettled();
		await settle();
		sized(293);
		expect(posted.map((j) => j.tier)).toEqual([1280]); // 293 x 3 x 1.4 = 1231
	});

	it('keeps the original until the copy is decoded, then swaps it with its alt text', async () => {
		await open();
		sized(293);
		let decoded = () => {};
		decode = () => new Promise((r) => (decoded = r));
		await land();
		expect(src()).toBe(PHOTO);
		decoded();
		await settle();
		expect(src()).toContain('/copy-');
		expect(slot.querySelectorAll('img')).toHaveLength(1);
		expect(slot.querySelector('img')?.alt).toBe('A harbor');
	});

	it('gets a bigger copy when its box or a zoom outgrows the one shown, and keeps the big one when it shrinks', async () => {
		await open();
		sized(293);
		await land();
		const small = src();
		vi.stubGlobal('devicePixelRatio', 4);
		window.dispatchEvent(new Event('resize'));
		expect(posted.map((j) => j.tier)).toEqual([1280, 1920]);
		expect(src()).toBe(small);
		await land();
		const big = src();
		expect(big).not.toBe(small);
		vi.stubGlobal('devicePixelRatio', 3);
		window.dispatchEvent(new Event('resize'));
		await settle();
		expect(src()).toBe(big);
	});

	it('shows the original again when the box needs more pixels than the biggest copy has', async () => {
		await open();
		sized(293);
		await land();
		pinch.scale = 2;
		pinch.dispatchEvent(new Event('resize')); // 293 x 3 x 2 x 1.4 = 2461
		await settle();
		expect(src()).toBe(PHOTO);
	});

	it('keeps the original when no copy can be made or the copy does not decode', async () => {
		await open();
		sized(293);
		worker?.onmessage?.({ data: { id: posted[0].id, error: 'not scaled: animated' } } as MessageEvent);
		await settle();
		expect(src()).toBe(PHOTO);
		stop();
		scale.reset();
		slot.replaceChildren();
		await open();
		sized(293);
		decode = () => Promise.reject(new Error('no'));
		await land();
		expect(src()).toBe(PHOTO);
		// It tries again the next time the box changes.
		decode = async () => {};
		window.dispatchEvent(new Event('resize'));
		await settle();
		expect(src()).toContain('/copy-');
	});

	it('starts from its copy when the same photo is drawn again', async () => {
		await open();
		sized(293);
		await land();
		const copy = src();
		stop();
		slot.replaceChildren();
		stop = drawPhoto(slot, PHOTO, '', null);
		expect(src()).toBe(copy);
		expect(posted).toHaveLength(1);
	});

	it('goes back to the original when the bigger copy it needs will not be made', async () => {
		await open();
		sized(293);
		await land();
		sized(400);
		expect(posted.map((j) => j.tier)).toEqual([1280, 1920]);
		expect(src()).toContain('/copy-');
		worker?.onmessage?.({ data: { id: posted[1].id, small: true } } as MessageEvent);
		await settle();
		expect(src()).toBe(PHOTO);
		// Drawn again, it starts from the original it needed, not from the small copy.
		stop();
		slot.replaceChildren();
		stop = drawPhoto(slot, PHOTO, '', null);
		expect(src()).toBe(PHOTO);
	});

	it('knows what is on screen when two swaps overlap and both fail', async () => {
		await open();
		sized(293);
		await land();
		const copy = src();
		const fail: (() => void)[] = [];
		decode = () => new Promise((_, no) => fail.push(() => no(new Error('no'))));
		sized(700);
		sized(293);
		for (const f of fail) f();
		await settle();
		expect(src()).toBe(copy);
		decode = async () => {};
		sized(700);
		await settle();
		expect(src()).toBe(PHOTO);
	});

	it('draws the last size asked for when an earlier picture decodes late', async () => {
		await open();
		sized(293);
		await land();
		const copy = src();
		const done: (() => void)[] = [];
		decode = () => new Promise((yes) => done.push(yes));
		sized(700);
		sized(293);
		done[1]();
		await settle();
		done[0]();
		await settle();
		expect(src()).toBe(copy);
	});

	it('watches the pane it scrolls in, once', async () => {
		const pane = document.createElement('div');
		stop = drawPhoto(slot, PHOTO, '', pane);
		expect(root).toBe(pane);
		expect(watching).toBe(1);
		near();
		expect(watching).toBe(0);
	});

	it('changes nothing when it stops while a copy decodes', async () => {
		await open();
		sized(293);
		let decoded = () => {};
		decode = () => new Promise((yes) => (decoded = yes));
		await land();
		stop();
		decoded();
		await settle();
		expect(src()).toBe(PHOTO);
	});

	it('changes nothing after it stops', async () => {
		await open();
		sized(293);
		stop();
		await land();
		window.dispatchEvent(new Event('resize'));
		await settle();
		expect(src()).toBe(PHOTO);
	});
});
