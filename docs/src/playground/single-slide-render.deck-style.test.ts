// THE DECK'S OWN `style:` REACHES THE PREVIEW FRAME (engineering/decisions/2026-12-22-positional-css.md §3b).
//
// renderInto writes the front matter's `style:`, as the engine bundle's `deckStyleCss` gives it, into the frame's author
// `<style id="lattice-theme">`, ahead of the Studio's own saved CSS: the CLI's order (engine sheet, theme, `style:`, saved
// finishes). These pin the order, the sanitizer on the way in (HARD RULE #22), the bytes of a deck with no `style:`, and
// that nothing caches the sheet past a change in its text (a render taken before the positional rewrite loaded must not
// stick once it has). The engine is stubbed; `deckStyleCss` is a stub too, counted, so a test can change its answer for
// the same deck, which is what a kernel landing between two renders does.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFramesOnWrite } from '@/test/frame-load';

vi.mock('../lib/render-engine', () => ({ renderMarkdown: vi.fn() }));
vi.mock('../lib/preview-sheet', () => ({ preparePreviewCss: async () => undefined, previewRenderer: async () => undefined }));
vi.mock('../lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: async () => {} }),
}));
vi.mock('./font-embed.js', () => ({ previewFontFaceCss: () => '' }));

import { renderMarkdown } from '../lib/render-engine';
import { __resetLiveRenderersForTest, clearDeckMemo, clearSanitizeMemo, clearSliceCache, createSingleSlideRenderer } from './single-slide-render';

const base = { themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' };
const HTML = '<article class="lattice"><section class="form" id="1"><div class="cell-stage"><h1>One</h1></div></section></article>';
const STYLED = '---\nstyle: "h1{color:rgb(200,30,30)}"\n---\n# One\n';
const PLAIN = '---\npalette: indaco\n---\n# One\n';

let deckCss: (md: string, html: string) => string;
let restoreFrames: () => void = () => {};

beforeEach(() => {
	restoreFrames();
	restoreFrames = loadFramesOnWrite();
	class RO {
		observe = vi.fn();
		unobserve = vi.fn();
		disconnect = vi.fn();
	}
	(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
	deckCss = (md) => (md.includes('style:') ? 'h1{color:rgb(200,30,30)}' : '');
	(window as unknown as { LatticePlayground: unknown }).LatticePlayground = {
		hasTheme: () => false,
		addThemes: () => {},
		deckStyleCss: (md: string, html: string) => deckCss(md, html),
	};
	(renderMarkdown as unknown as ReturnType<typeof vi.fn>).mockReset();
	(renderMarkdown as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => ({ html: HTML, css: '.engine{}' }));
	clearDeckMemo();
	clearSliceCache();
	clearSanitizeMemo();
	__resetLiveRenderersForTest();
	document.body.innerHTML = '';
});

/** jsdom never parses a srcdoc: furnish what the patch and restyle paths look for (single-slide-render.cache-keys.test.ts). */
function fakeLiveDocument(h: HTMLElement): void {
	const doc = (h.querySelector('iframe') as HTMLIFrameElement).contentDocument as Document;
	doc.head.innerHTML = '<style id="lattice-theme">/* the resident sheet */</style>';
	doc.body.innerHTML = '<article class="lattice"><section class="form" id="1"><div class="cell-stage"><h1>resident</h1></div></section></article>';
	(h as HTMLElement & { __latticePendingLoad?: boolean }).__latticePendingLoad = false;
}

function host() {
	const h = document.createElement('figure');
	document.body.appendChild(h);
	return h;
}

/** The text of the frame's author `<style>` as the renderer last wrote it. */
function authorStyle(h: HTMLElement): string {
	const doc = (h.querySelector('iframe') as HTMLIFrameElement).getAttribute('srcdoc') ?? '';
	const start = doc.indexOf('<style id="lattice-theme">');
	expect(start, 'the frame has no author <style>').toBeGreaterThan(-1);
	return doc.slice(start + '<style id="lattice-theme">'.length, doc.indexOf('</style>', start));
}

describe("renderInto applies the deck's front-matter style:", () => {
	it('writes it into the author <style>, after the engine sheet', async () => {
		const h = host();
		await createSingleSlideRenderer(base).renderInto(h, STYLED, false);
		expect(authorStyle(h)).toContain('h1{color:rgb(200,30,30)}');
		const doc = (h.querySelector('iframe') as HTMLIFrameElement).getAttribute('srcdoc') ?? '';
		expect(doc.indexOf('.engine{}'), 'the engine sheet must come first').toBeLessThan(doc.indexOf('h1{color:rgb(200,30,30)}'));
	});

	it("puts it BEFORE the Studio's saved CSS, so a saved finish still wins as it does in the CLI", async () => {
		const h = host();
		await createSingleSlideRenderer(base).renderInto(h, STYLED, false, undefined, undefined, undefined, '.saved{color:blue}');
		const author = authorStyle(h);
		expect(author.indexOf('h1{color:rgb(200,30,30)}')).toBeGreaterThan(-1);
		expect(author.indexOf('h1{color:rgb(200,30,30)}')).toBeLessThan(author.indexOf('.saved{color:blue}'));
		expect(author).toContain('/* studio-extra-css */');
	});

	it('passes it through sanitizeStyleText: a </style> in the sheet cannot close the element', async () => {
		deckCss = () => 'h1{color:red}</style><script>window.__pwned=1</script>';
		const h = host();
		await createSingleSlideRenderer(base).renderInto(h, STYLED, false);
		// The break-out is escaped, so the payload stays text inside the one author element (RAWTEXT): the element
		// closes only after it, and no `</style>` of the author's reaches the document.
		const author = authorStyle(h);
		expect(author).toContain('h1{color:red}');
		expect(author).toContain('window.__pwned=1');
		expect(author).not.toMatch(/<\/style/i);
	});

	it('leaves a deck with no style: exactly as it was: an empty author <style>, or the saved CSS alone', async () => {
		const h = host();
		await createSingleSlideRenderer(base).renderInto(h, PLAIN, false);
		expect(authorStyle(h)).toBe('');
		const h2 = host();
		await createSingleSlideRenderer(base).renderInto(h2, `${PLAIN}\n`, false, undefined, undefined, undefined, '.saved{color:blue}');
		expect(authorStyle(h2)).toBe('/* studio-extra-css */\n.saved{color:blue}');
	});

	it('a changed sheet for the same deck never takes the patch path past the resident <style>', async () => {
		// What the positional rewrite landing between two renders looks like: the same slide, a new sheet. The patch path
		// reuses the RESIDENT author <style>, so its gate must key on the sheet's text. jsdom builds no live document from a
		// srcdoc, so one is furnished (as single-slide-render.cache-keys.test.ts does), which is what makes the path reachable.
		const deck = `${STYLED}\n---\n\n# Two\n\n---\n\n# Three\n`;
		const parts = deck.split(/\n-{3,}\n/);
		const r = createSingleSlideRenderer(base);
		const h = host();
		const draw = (i: number) => r.renderInto(h, deck, false, undefined, undefined, undefined, undefined, { slideIndex: i, slideCount: parts.length, slideMarkdown: parts[i], focused: true });
		deckCss = () => 'section:nth-of-type(1) h1{color:red}';
		await draw(0);
		fakeLiveDocument(h);
		const same = await draw(1);
		expect(same.writePath, 'an unchanged sheet must keep the cheap patch path').toBe('patch');
		deckCss = () => 'section.lattice-pos-n0p1 h1{color:red}';
		fakeLiveDocument(h);
		const moved = await draw(2);
		expect(moved.writePath, 'the new sheet was patched past: the old <style> stayed resident').not.toBe('patch');
		const live = (h.querySelector('iframe') as HTMLIFrameElement).contentDocument?.getElementById('lattice-theme')?.textContent ?? '';
		const written = moved.writePath === 'restyle' ? live : authorStyle(h);
		expect(written).toContain('section.lattice-pos-n0p1 h1{color:red}');
		expect(written).not.toContain('section:nth-of-type(1)');
	});

	it('does not double the sheet when a render re-enters with the caller’s own CSS', async () => {
		const h = host();
		const r = createSingleSlideRenderer(base);
		await r.renderInto(h, STYLED, false, undefined, undefined, undefined, '.saved{}');
		await r.renderInto(h, `${STYLED}\n`, false, undefined, undefined, undefined, '.saved{}');
		const author = authorStyle(h);
		expect(author.split('h1{color:rgb(200,30,30)}').length - 1).toBe(1);
	});
});
