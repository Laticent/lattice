// THE FRAME SHOWS THE DOCUMENT IT WAS LAST GIVEN (`stampWrite` / `writtenBy` in single-slide-render.ts).
//
// WebKit, under load, committed an EARLIER srcdoc navigation and dropped the newer one assigned while it was still
// loading. The frame's `srcdoc` attribute held the newest deck, its document showed the previous one, the load side
// took that document for the newest write's and revealed it, and nothing rendered again: the Studio preview kept a stale
// slide for good (docs/e2e/draw-frame-preview.spec.ts:119 on webkit-tablet, 2026-12-06).
//
// jsdom never parses a srcdoc into the frame, so these tests stand in for the browser's commit: they give the frame a
// document stamped by a chosen write and fire its `onload`, the same handler the reveal poll calls. What a real engine
// commits, and when, is the e2e's to show.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/render-engine', () => ({ renderMarkdown: vi.fn(async () => ({ html: '<section></section>', css: '' })) }));
vi.mock('../lib/preview-sheet', () => ({ preparePreviewCss: async () => undefined, previewRenderer: async () => undefined }));
vi.mock('../lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: async () => {} }),
}));
vi.mock('./font-embed.js', () => ({ previewFontFaceCss: () => '' }));

import { renderMarkdown } from '../lib/render-engine';
import { clearDeckMemo, clearSliceCache, createSingleSlideRenderer } from './single-slide-render';

const opts = { themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' };

type Host = HTMLElement & { __latticeRestyleSig?: string; __latticePendingLoad?: boolean; __latticeWriteGen?: number; __latticeStaleRewrites?: number };

beforeEach(() => {
	class RO {
		observe = vi.fn();
		unobserve = vi.fn();
		disconnect = vi.fn();
	}
	(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
	(window as unknown as { LatticePlayground: unknown }).LatticePlayground = { hasTheme: () => false, addThemes: () => {} };
	(renderMarkdown as unknown as ReturnType<typeof vi.fn>).mockReset();
	clearDeckMemo();
	clearSliceCache();
	let n = 0;
	(renderMarkdown as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => ({ html: `<article class="lattice"><section>render ${++n}</section></article>`, css: '' }));
});
afterEach(() => {
	(window as unknown as { LatticePlayground?: unknown }).LatticePlayground = undefined;
	document.body.innerHTML = '';
});

/** A committed document, as the browser would show it: stamped by write `gen` (or by none), with a painted slide. */
function committed(gen: number | null): Document {
	const doc = document.implementation.createHTMLDocument('');
	if (gen !== null) doc.documentElement.setAttribute('data-lattice-write', String(gen));
	doc.body.innerHTML = '<article class="lattice"><section></section></article>';
	return doc;
}

/** Make the live frame report `doc` as its document, then fire the load the browser would fire for it. */
function commit(fr: HTMLIFrameElement, doc: Document) {
	Object.defineProperty(fr, 'contentDocument', { configurable: true, get: () => doc });
	(fr.onload as (() => void) | null)?.();
}

describe('a stale srcdoc commit is never taken for the newest write', () => {
	it('re-sends the newest document over an older one that committed after it, and keeps the load pending', async () => {
		const r = createSingleSlideRenderer(opts);
		try {
			const host = document.createElement('figure') as Host;
			document.body.appendChild(host);
			await r.renderInto(host, '# first', false);
			// A second full write while the first still loads. Another frame box, so it writes at once rather than wait
			// for the first to commit (the document-load wait), which is the overlap WebKit loses.
			host.__latticeRestyleSig = 'another box';
			await r.renderInto(host, '# second', false);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			const newest = fr.srcdoc;
			expect(newest).toContain('data-lattice-write="2"');
			expect(newest).toContain('render 2');

			// THE STALE COMMIT: the first write's document arrives after the second write was assigned.
			const sets = vi.fn();
			const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
			Object.defineProperty(fr, 'srcdoc', { configurable: true, get: () => desc?.get?.call(fr), set: (v: string) => { sets(v); desc?.set?.call(fr, v); } });
			commit(fr, committed(1));
			expect(sets).toHaveBeenCalledTimes(1);
			expect(sets).toHaveBeenLastCalledWith(newest);
			expect(host.__latticeStaleRewrites).toBe(1);
			expect(host.__latticePendingLoad).toBe(true);

			// The re-sent document commits: now the load settles.
			commit(fr, committed(2));
			expect(sets).toHaveBeenCalledTimes(1);
			expect(host.__latticePendingLoad).toBe(false);
		} finally {
			r.dispose();
		}
	});

	it('answers one stale document once, though the reveal poll and its own load both see it', async () => {
		// The reveal poll is a 100 ms interval: fake only the interval, so its ticks are driven, not waited for.
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		const r = createSingleSlideRenderer(opts);
		try {
			const host = document.createElement('figure') as Host;
			document.body.appendChild(host);
			await r.renderInto(host, '# first', false);
			host.__latticeRestyleSig = 'another box';
			await r.renderInto(host, '# second', false);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			const sets = vi.fn();
			const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
			Object.defineProperty(fr, 'srcdoc', { configurable: true, get: () => desc?.get?.call(fr), set: (v: string) => { sets(v); desc?.set?.call(fr, v); } });
			// The stale document paints: the reveal poll (every 100 ms) finds it and re-sends. It stays in the frame
			// while the re-sent navigation is in flight, so the poll keeps seeing it, and then its own load fires.
			const stale = committed(1);
			Object.defineProperty(fr, 'contentDocument', { configurable: true, get: () => stale });
			vi.advanceTimersByTime(100);
			expect(sets).toHaveBeenCalledTimes(1);
			vi.advanceTimersByTime(400);
			(fr.onload as (() => void) | null)?.();
			expect(sets).toHaveBeenCalledTimes(1);
			expect(host.__latticeStaleRewrites).toBe(1);
			expect(host.__latticePendingLoad).toBe(true);
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});

	it('stops re-sending after a bounded number of stale commits', async () => {
		const r = createSingleSlideRenderer(opts);
		try {
			const host = document.createElement('figure') as Host;
			document.body.appendChild(host);
			await r.renderInto(host, '# first', false);
			host.__latticeRestyleSig = 'another box';
			await r.renderInto(host, '# second', false);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			for (let i = 0; i < 6; i++) commit(fr, committed(1));
			expect(host.__latticeStaleRewrites).toBe(3);
			expect(host.__latticePendingLoad).toBe(true);
		} finally {
			r.dispose();
		}
	});

	it('takes a document no write stamped, as before (about:blank)', async () => {
		const r = createSingleSlideRenderer(opts);
		try {
			const host = document.createElement('figure') as Host;
			document.body.appendChild(host);
			await r.renderInto(host, '# only', false);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			commit(fr, committed(null));
			expect(host.__latticeStaleRewrites).toBeUndefined();
			expect(host.__latticePendingLoad).toBe(false);
		} finally {
			r.dispose();
		}
	});

	it('leaves a newer write’s document to that write', async () => {
		const r = createSingleSlideRenderer(opts);
		try {
			const host = document.createElement('figure') as Host;
			document.body.appendChild(host);
			await r.renderInto(host, '# first', false);
			host.__latticeRestyleSig = 'another box';
			await r.renderInto(host, '# second', false);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			commit(fr, committed(3));
			expect(host.__latticeStaleRewrites).toBeUndefined();
			expect(host.__latticePendingLoad).toBe(true);
		} finally {
			r.dispose();
		}
	});
});
