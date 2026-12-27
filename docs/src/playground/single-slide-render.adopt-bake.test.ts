// `adoptBake`: the renderer half of the Studio newcomer bake
// (engineering/decisions/2026-11-08-studio-newcomer-bake.md). A bake is the PARTS of one full write
// plus the host state it leaves; the renderer builds the document from them with its own nonce.
//
// jsdom does not parse a srcdoc into the frame, so whether the first live render then PATCHES the
// adopted document is a browser fact, pinned in e2e/studio-newcomer-bake.spec.ts. What is module
// logic, and tested here: what a bake must match to be adopted, that the document it writes carries
// this page load's nonce, the state it seeds, and that a render waits for an adopted document to load.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/render-engine', () => ({ renderMarkdown: vi.fn(async () => ({ html: '<div class="feybon"><section><h1>Hi</h1></section></div>', css: '.x{}', width: 1280, height: 720 })) }));
vi.mock('../lib/preview-sheet', () => ({ preparePreviewCss: async () => undefined, previewRenderer: async () => undefined }));
vi.mock('../lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: async () => {} }),
}));
vi.mock('./font-embed.js', () => ({ previewFontFaceCss: () => '' }));

import { PAGE_SCRIPT_NONCE } from './page-script-nonce.js';
import { type BakedWrite, bakeSourceKey, clearDeckMemo, clearSliceCache, createSingleSlideRenderer, type NewcomerBake } from './single-slide-render';

const opts = { themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js', scaleImages: true, liveLayout: true };
const DECK = '# One\n\n---\n\n# Two';

type Host = HTMLElement & { __feybonFrameSig?: string; __feybonRestyleSig?: string; __feybonPendingLoad?: boolean; __feybonDocLoad?: Promise<void> };

// jsdom fires its own `load` on a frame inserted with `srcdoc` set, without loading the document. The live frame is
// inserted that way now (writeSrcdoc writes a new frame, then appends it, so Firefox serves it from the worker), so these
// tests stop jsdom's own frame loads: every load below is one a test fires itself, when the document it models lands.
const stopFrameLoad = (e: Event) => {
	if (e.target instanceof HTMLIFrameElement) e.stopImmediatePropagation();
};

beforeEach(() => {
	document.addEventListener('load', stopFrameLoad, true);
	class RO {
		observe = vi.fn();
		unobserve = vi.fn();
		disconnect = vi.fn();
	}
	(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: () => false, addThemes: () => {} };
	document.documentElement.setAttribute('data-palette', 'cuoio');
	document.documentElement.setAttribute('data-mode', 'light');
	clearDeckMemo();
	clearSliceCache();
});
afterEach(() => {
	document.removeEventListener('load', stopFrameLoad, true);
	(window as unknown as { FeybonPlayground?: unknown }).FeybonPlayground = undefined;
	document.body.innerHTML = '';
});

function mountHost(): Host {
	const host = document.createElement('figure') as Host;
	document.body.appendChild(host);
	return host;
}

/** A bake made the way the build makes one: a real write through `captureWrite`, and the host state after it. */
async function makeBake(): Promise<NewcomerBake> {
	let write: BakedWrite | null = null;
	const r = createSingleSlideRenderer({ ...opts, captureWrite: (p) => (write = p) });
	const host = mountHost();
	try {
		const out = await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, { slideIndex: 0, slideCount: 2, slideMarkdown: '# One', deckId: 'd' });
		expect(out.writePath).toBe('write');
		const h = host as Host & { __feybonFrameCss?: NewcomerBake['host']['frameCss']; __feybonShownSlide?: NewcomerBake['host']['shownSlide'] };
		if (!write) throw new Error('no write captured');
		return {
			v: 1,
			src: bakeSourceKey(DECK),
			slideIndex: 0,
			palette: 'cuoio',
			flags: 'LI',
			runtimeUrl: opts.runtimeUrl,
			write,
			host: { frameSig: h.__feybonFrameSig as string, restyleSig: h.__feybonRestyleSig as string, frameCss: h.__feybonFrameCss as NewcomerBake['host']['frameCss'], shownSlide: h.__feybonShownSlide as NewcomerBake['host']['shownSlide'] },
		};
	} finally {
		r.dispose();
		host.remove();
	}
}

describe('adoptBake', () => {
	it('writes the bake into a fresh host, with this page load’s nonce, and seeds the write’s state', async () => {
		const bake = await makeBake();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			expect(r.adoptBake(host, bake, { markdown: DECK, slideIndex: 0 })).toBe(true);
			expect(host.getAttribute('data-feybon-bake')).toBe('adopted');
			const fr = host.querySelector<HTMLIFrameElement>('iframe.live');
			expect(fr).not.toBeNull();
			const doc = fr?.srcdoc ?? '';
			expect(doc).toContain('<h1>Hi</h1>');
			expect(doc).toContain(`nonce="${PAGE_SCRIPT_NONCE}"`);
			expect(host.__feybonFrameSig).toBe(bake.host.frameSig);
			expect(host.__feybonRestyleSig).toBe(bake.host.restyleSig);
			expect(host.__feybonPendingLoad).toBe(true);
			expect(host.__feybonDocLoad).toBeInstanceOf(Promise);
		} finally {
			r.dispose();
		}
	});

	describe('the shared stylesheet of an adopted bake', () => {
		const RULE = 'article.feybon > :where(section):not([\\20 root]){color-scheme:dark}';
		const sheet = (base: string) => `@font-face{font-family:A;src:url('${base}fonts/a.woff2')}`;
		const ROOT = '/playground/v/abc/palettes/';
		const texts: string[] = [];
		beforeEach(() => {
			texts.length = 0;
			vi.stubGlobal(
				'Blob',
				class {
					constructor(parts: string[]) {
						texts.push(parts.join(''));
					}
				},
			);
			Object.assign(URL, { createObjectURL: () => `blob:sheet-${texts.length}`, revokeObjectURL: () => {} });
		});
		afterEach(() => {
			vi.unstubAllGlobals();
			Reflect.deleteProperty(URL, 'createObjectURL');
			Reflect.deleteProperty(URL, 'revokeObjectURL');
		});
		/** Adopt `bake` with `css` and `absoluteCss`, and give the stylesheet texts the renderer served. */
		const served = async (css: string, absoluteCss?: string) => {
			const bake = await makeBake();
			texts.length = 0;
			const r = createSingleSlideRenderer(opts);
			try {
				const host = mountHost();
				expect(r.adoptBake(host, { ...bake, absoluteCss, write: { ...bake.write, css } }, { markdown: DECK, slideIndex: 0 })).toBe(true);
				expect(host.querySelector<HTMLIFrameElement>('iframe.live')?.srcdoc).toContain('blob:sheet-1');
				return [...texts];
			} finally {
				r.dispose();
			}
		};

		// The marker is in the ready text only, so a renderer that built its own from `css` would not serve it.
		it('is the ready text the take handed over, not the sheet read again', async () => {
			const ready = `${sheet(location.origin + ROOT)}/* ready light */`;
			expect(await served(`${sheet(ROOT)}/* light */`, ready)).toEqual([ready]);
		});

		it('is the ready text for a dark bake too: its one rule goes in the mode element', async () => {
			const ready = `${sheet(location.origin + ROOT)}/* ready dark */`;
			expect(await served(`${sheet(ROOT)}/* dark */${RULE}`, ready)).toEqual([ready]);
		});

		it('is made from the sheet when a bake carries its own and no ready text came', async () => {
			expect(await served(`${sheet(ROOT)}/* own */`)).toEqual([`${sheet(location.origin + ROOT)}/* own */`]);
		});
	});

	it.each([
		['runtime', (b: NewcomerBake) => ({ ...b, runtimeUrl: 'https://x/other.js' })],
		['flags', (b: NewcomerBake) => ({ ...b, flags: 'I' })],
		['theme', (b: NewcomerBake) => ({ ...b, palette: 'indaco' })],
		['slide', (b: NewcomerBake) => ({ ...b, slideIndex: 1 })],
		['source', (b: NewcomerBake) => ({ ...b, src: bakeSourceKey(`${DECK}!`) })],
		['shape', (b: NewcomerBake) => ({ ...b, v: 2 }) as unknown as NewcomerBake],
	])('refuses a bake whose %s does not match, and writes nothing', async (why, mutate) => {
		const bake = mutate(await makeBake());
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			expect(r.adoptBake(host, bake, { markdown: DECK, slideIndex: 0 })).toBe(false);
			expect(host.getAttribute('data-feybon-bake')).toBe(`refused:${why}`);
			expect(host.querySelector('iframe.live')).toBeNull();
		} finally {
			r.dispose();
		}
	});

	it('refuses a bake for the other mode', async () => {
		const bake = await makeBake();
		document.documentElement.setAttribute('data-mode', 'dark');
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			expect(r.adoptBake(host, bake, { markdown: DECK, slideIndex: 0 })).toBe(false);
			expect(host.getAttribute('data-feybon-bake')).toBe('refused:theme');
		} finally {
			r.dispose();
		}
	});

	it('refuses a host the renderer has already written', async () => {
		const bake = await makeBake();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, { slideIndex: 0, slideCount: 2, slideMarkdown: '# One', deckId: 'd' });
			expect(r.adoptBake(host, bake, { markdown: DECK, slideIndex: 0 })).toBe(false);
			expect(host.getAttribute('data-feybon-bake')).toBe('refused:written');
		} finally {
			r.dispose();
		}
	});

	it('makes the first render wait for the adopted document to load, then clears the wait', async () => {
		const bake = await makeBake();
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			expect(r.adoptBake(host, bake, { markdown: DECK, slideIndex: 0 })).toBe(true);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			const first = fr.srcdoc;
			let settled = false;
			const render = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, { slideIndex: 0, slideCount: 2, slideMarkdown: '# One', deckId: 'd' }).then((o) => {
				settled = true;
				return o;
			});
			// Fake time, 3 s of it, well under the bound: the render reaches its wait and stays parked there.
			await vi.advanceTimersByTimeAsync(3000);
			expect(settled).toBe(false);
			expect(fr.srcdoc).toBe(first);
			// The adopted document loads (the browser's onload, or the reveal poll's paint detection).
			fr.onload?.(new Event('load'));
			const bakeLoad = host.__feybonDocLoad;
			const out = await render;
			// The bake's wait is released. jsdom loads nothing, so the render's own full write now holds the frame's
			// pending load, for the next render to wait on (single-slide-render.ts, the document-load wait).
			expect(host.__feybonDocLoad).not.toBe(bakeLoad);
			// jsdom never parses the srcdoc, so there is no `.feybon` to patch and the render writes; in a
			// browser it patches (e2e/studio-newcomer-bake.spec.ts).
			expect(out.ok).toBe(true);
			expect(out.writePath).toBe('write');
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});
});

// The same wait, for an ordinary full write: a first Studio visit with no bake issued two renders with the same
// signature 8 to 21 ms apart, and the second wrote the whole document again because the first was still loading
// (engineering/decisions/2026-11-08-studio-newcomer-bake.md §7). In a browser the waiting render then patches the loaded document;
// jsdom parses nothing, so here it writes once the wait ends. What is module logic: it waits, and it is bounded.
describe('a full write still loading', () => {
	const SLIDE = { slideIndex: 0, slideCount: 2, slideMarkdown: '# One', deckId: 'd' };

	it('makes the next render wait for it to load before touching the frame', async () => {
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			const first = await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			expect(first.writePath).toBe('write');
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			const written = fr.srcdoc;
			let settled = false;
			const second = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE).then((o) => {
				settled = true;
				return o;
			});
			await vi.advanceTimersByTimeAsync(3000);
			// Parked on the first write's load: no second document yet.
			expect(settled).toBe(false);
			expect(fr.srcdoc).toBe(written);
			fr.onload?.(new Event('load'));
			expect((await second).ok).toBe(true);
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});

	it('writes anyway once the bound passes, for a frame that never loads', async () => {
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			const second = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			await vi.advanceTimersByTimeAsync(30_100);
			const out = await second;
			expect(out.ok).toBe(true);
			expect(out.writePath).toBe('write');
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});

	it('a render a newer write owns stands down, and leaves that write\'s waiters alone', async () => {
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			let bSettled = false;
			// B parks on the first write's load.
			const b = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE).then((o) => {
				bSettled = true;
				return o;
			});
			await vi.advanceTimersByTimeAsync(1000);
			// C starts later and needs another box, so it writes at once: a newer document, still loading.
			const rs = host.__feybonRestyleSig;
			host.__feybonRestyleSig = 'another box';
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			const cWrite = fr.srcdoc;
			const cLoad = host.__feybonDocLoad;
			// Put back the box B asked for, so C's document is one B can patch.
			host.__feybonRestyleSig = rs;
			await vi.advanceTimersByTimeAsync(10);
			// C owns the frame now, so B stands down without writing and without releasing C's waiters.
			expect(bSettled).toBe(true);
			expect((await b).ok).toBe(false);
			expect(fr.srcdoc).toBe(cWrite);
			expect(host.__feybonDocLoad).toBe(cLoad);
			// D, newer than C, finds C's document loading: it waits on it rather than writing behind it.
			let dSettled = false;
			const d = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE).then((o) => {
				dSettled = true;
				return o;
			});
			await vi.advanceTimersByTimeAsync(3000);
			expect(dSettled).toBe(false);
			expect(fr.srcdoc).toBe(cWrite);
			fr.onload?.(new Event('load'));
			expect((await d).ok).toBe(true);
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});

	it('waits again when an older render gives up and writes while it waits, instead of writing behind it', async () => {
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
			// Count every write from here on (the mocked engine returns the same document each time, so the text
			// alone cannot tell two writes apart).
			let writes = 0;
			const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
			if (!d?.set) throw new Error('no srcdoc accessor');
			const { set } = d;
			Object.defineProperty(fr, 'srcdoc', { configurable: true, get: d.get, set(v: string) { writes++; set.call(this, v); } });
			const b = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			await vi.advanceTimersByTimeAsync(500);
			let cSettled = false;
			const c = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE).then((o) => {
				cSettled = true;
				return o;
			});
			// The first document never loads. B's bound passes first: it writes, which releases C.
			await vi.advanceTimersByTimeAsync(29_600);
			expect((await b).writePath).toBe('write');
			expect(writes).toBe(1);
			// C, newer than B, waits again on B's document instead of writing a second one behind it.
			await vi.advanceTimersByTimeAsync(3000);
			expect(cSettled).toBe(false);
			expect(writes).toBe(1);
			fr.onload?.(new Event('load'));
			expect((await c).ok).toBe(true);
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});

	it('releases a waiting render when the host leaves the page, instead of holding it for the whole bound', async () => {
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			let settled = false;
			const second = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE).then((o) => {
				settled = true;
				return o;
			});
			await vi.advanceTimersByTimeAsync(50);
			expect(settled).toBe(false);
			host.remove();
			// The reveal poll's next tick (100 ms) sees the host gone, stops, and releases the waiter, which stands down.
			await vi.advanceTimersByTimeAsync(200);
			expect(settled).toBe(true);
			expect((await second).ok).toBe(false);
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});

	it('the bound itself releases a waiter when nothing else will (the poll already stopped)', async () => {
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost() as Host & { __feybonRevealPoll?: ReturnType<typeof setInterval> };
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			// Stop the poll without letting it release anyone, so only the render's own timer can.
			clearInterval(host.__feybonRevealPoll);
			let settled = false;
			const second = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE).then((o) => {
				settled = true;
				return o;
			});
			await vi.advanceTimersByTimeAsync(29_000);
			expect(settled).toBe(false);
			await vi.advanceTimersByTimeAsync(1_100);
			expect(settled).toBe(true);
			expect((await second).writePath).toBe('write');
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});

	it('does not wait when the next render needs another frame box, which only a write can give', async () => {
		vi.useFakeTimers();
		const r = createSingleSlideRenderer(opts);
		try {
			const host = mountHost();
			await r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE);
			host.__feybonRestyleSig = 'another box';
			let settled = false;
			const second = r.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, SLIDE).then((o) => {
				settled = true;
				return o;
			});
			await vi.advanceTimersByTimeAsync(50);
			expect(settled).toBe(true);
			expect((await second).writePath).toBe('write');
		} finally {
			r.dispose();
			vi.useRealTimers();
		}
	});
});
