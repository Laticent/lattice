// @vitest-environment jsdom
// The editor's image node asks for its own photo's bytes (#3644). A photo the Library holds but whose bytes come back
// unreadable must be asked for once, not once per repaint: two such nodes used to repaint each other and ask forever
// (the checker's finding 4 on #3692).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const urls = vi.hoisted(() => {
	let onChange: () => void = () => {};
	return {
		/** Answer after a fake-clock delay that differs per name, so two nodes' answers interleave as they did in the loop. */
		ensureAssetUrlsFor: vi.fn(
			(names: readonly string[]) =>
				new Promise<Record<string, string>>((resolve) => {
					setTimeout(() => resolve({}), names[0] === 'a' ? 5 : names[0] === 'b' ? 9 : 0);
				}),
		),
		hasAssetName: vi.fn(() => true),
		onAssetUrlsChanged: vi.fn((fn: () => void) => {
			onChange = fn;
			return () => {};
		}),
		studioSamplesBase: vi.fn(() => null),
		fireChange: () => onChange(),
	};
});
vi.mock('./media-urls', () => urls);

import { imageNodeView } from './image-node-view';

type Node = Parameters<typeof imageNodeView>[0];
const node = (src: string) => ({ attrs: { src, alt: '' }, type: {} }) as unknown as Node;
const calls = (name: string) => urls.ensureAssetUrlsFor.mock.calls.filter(([n]) => n[0] === name).length;

// The clock is fake: the test moves it, so no answer depends on how fast the machine is.
beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('an image node whose photo cannot be read', () => {
	it('asks for each photo once, says it could not be read, and asks again only when the Library changes', async () => {
		const a = imageNodeView(node('asset:a'), {} as never, () => undefined);
		imageNodeView(node('asset:b'), {} as never, () => undefined);
		// 200 ms of fake time: the old code asked about 14 times for each photo in that span.
		await vi.advanceTimersByTimeAsync(200);
		expect(calls('a')).toBe(1);
		expect(calls('b')).toBe(1);
		expect(a.dom.textContent).toContain('Photo could not be read: a');
		urls.fireChange();
		await vi.advanceTimersByTimeAsync(100);
		expect(calls('a')).toBe(2);
		expect(calls('b')).toBe(2);
	});
});

describe('an image node whose photo failed to read once', () => {
	it('a new node for the same photo asks again and draws it', async () => {
		urls.ensureAssetUrlsFor.mockClear();
		let readable = false;
		urls.ensureAssetUrlsFor.mockImplementation(
			(names: readonly string[]) =>
				new Promise<Record<string, string>>((resolve) => {
					setTimeout(() => resolve(names[0] === 'c' && readable ? { c: 'blob:c' } : {}), 1);
				}),
		);
		const first = imageNodeView(node('asset:c'), {} as never, () => undefined);
		await vi.advanceTimersByTimeAsync(50);
		expect(first.dom.textContent).toContain('Photo could not be read: c');
		readable = true;
		const second = imageNodeView(node('asset:c'), {} as never, () => undefined);
		await vi.advanceTimersByTimeAsync(50);
		expect(second.dom.querySelector('img')?.getAttribute('src')).toBe('blob:c');
		// The repaint drew the first node too; neither asked again on its own.
		expect(first.dom.querySelector('img')?.getAttribute('src')).toBe('blob:c');
		expect(calls('c')).toBe(2);
	});
});
