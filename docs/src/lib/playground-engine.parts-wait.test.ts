import { afterEach, describe, expect, it, vi } from 'vitest';

// A render that waits for a part of the preview runtime (lib/runtime/parts/table.mjs) must not draw after a newer one: on a
// slow link the older deck came back over the deck the reader had just opened.

vi.mock('./render-engine', () => ({ renderMarkdown: async (_pg: unknown, md: string) => ({ html: `<section class="collage">${md}</section>`, css: '', width: 1280, height: 720 }) }));
vi.mock('./load-engine', () => ({ ensureEngine: async () => {} }));
vi.mock('./fit-pack-wanted', () => ({ mayWantMeasuredSplit: () => false }));
vi.mock('./theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, fetch: async () => {}, baseVersion: () => 0, baseSignature: () => '', growBase: async () => false, backstop: async () => false }),
}));

import { createEngineBridge } from './playground-engine';

const state = { frameSig: '', lastSections: null };

function setup() {
	const drawn: string[] = [];
	(window as unknown as Record<string, unknown>).FeybonPlayground = { hasTheme: () => true };
	(window as unknown as Record<string, unknown>).FeybonDeckPreview = {
		renderDeck: (a: { html: string }) => {
			drawn.push(a.html);
			return { count: 1, state, patched: true, anchor: null };
		},
	};
	const frame = document.createElement('iframe');
	document.body.append(frame);
	let land: () => void = () => {};
	const asked: string[][] = [];
	(frame.contentWindow as unknown as Record<string, unknown>).__feybonPartsFor = (names: string[]) => {
		asked.push(names);
		return names.length ? new Promise<void>((r) => (land = r)) : null;
	};
	return { bridge: createEngineBridge('/palettes/', '/rt.js', undefined, []), frame, drawn, asked, land: () => land() };
}
afterEach(() => {
	document.body.replaceChildren();
	(window as unknown as Record<string, unknown>).FeybonPlayground = undefined;
	(window as unknown as Record<string, unknown>).FeybonDeckPreview = undefined;
});

describe('a filmstrip render waiting for a runtime part', () => {
	it('draws once the part lands', async () => {
		const { bridge, frame, drawn, asked, land } = setup();
		const out = bridge.renderInto(frame, 'first', 'cuoio', 'light', state, false);
		await vi.waitFor(() => expect(asked).toEqual([['tiles']]));
		expect(drawn).toEqual([]);
		land();
		expect((await out).status).toBe('rendered');
		expect(drawn).toHaveLength(1);
	});

	it('draws nothing after a newer render, and never puts the older deck back', async () => {
		const { bridge, frame, drawn, asked, land } = setup();
		const older = bridge.renderInto(frame, 'first', 'cuoio', 'light', state, false);
		await vi.waitFor(() => expect(asked).toHaveLength(1));
		const newer = await bridge.renderInto(frame, 'another deck', 'cuoio', 'light', state, true);
		land();
		expect(newer.status).toBe('rendered');
		expect((await older).status).toBe('overtaken');
		expect(drawn).toHaveLength(1);
		expect(drawn[0]).toContain('another deck');
	});

	it('ends its wait when the scheduler says a change arrived', async () => {
		const { bridge, frame, drawn, asked } = setup();
		const out = bridge.renderInto(frame, 'first', 'cuoio', 'light', state, false);
		await vi.waitFor(() => expect(asked).toHaveLength(1));
		bridge.overtake();
		expect((await out).status).toBe('overtaken');
		expect(drawn).toEqual([]);
	});

	it('draws nothing when the newer render started before this one had anything to wait for', async () => {
		const { bridge, frame, drawn, land } = setup();
		const older = bridge.renderInto(frame, 'first', 'cuoio', 'light', state, false);
		const newer = bridge.renderInto(frame, 'another deck', 'cuoio', 'light', state, true);
		expect((await newer).status).toBe('rendered');
		land();
		expect((await older).status).toBe('overtaken');
		expect(drawn).toHaveLength(1);
		expect(drawn[0]).toContain('another deck');
	});
});
