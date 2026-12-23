// buildDeckRender carries the deck's front-matter `style:` into every export and reading surface built on it (PDF,
// handout PDF, PPTX/ODP, Images, the Stage window, print, the article): engineering/decisions/2026-12-22-positional-css.md
// §3b. Pinned: the CLI's order (engine sheet, theme, `style:`, then the Studio's saved CSS), in both the scoped and the
// flat sheet; the sanitizer on the way in (HARD RULE #22); the sheet read against the FULL render, so a hidden slide
// still counts for its pane classes; and the bytes of a deck with no `style:`.

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Slide 2 is hidden, so the shown html differs from the full render: reading the shown html instead fails the test below.
const HTML_FULL =
	'<section data-lattice-slide="1" id="1"><h1>One</h1></section><section data-lattice-slide="2" id="2" data-lattice-hidden="true"><h1>Two</h1></section><section data-lattice-slide="3" id="3"><h1>Three</h1></section>';

let deckCss: (md: string, html: string) => string;
const seenHtml: string[] = [];

async function load() {
	(window as unknown as { LatticePlayground: unknown }).LatticePlayground = {
		addThemes: () => {},
		hasTheme: () => true,
		deckStyleCss: (md: string, html: string, o?: { scoped?: boolean }) => {
			seenHtml.push(html);
			const css = deckCss(md, html);
			return css && o?.scoped ? `/* scoped */${css}` : css;
		},
	};
	vi.resetModules();
	vi.doMock('@/lib/theme-fetch', () => ({
		createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: async () => '', has: () => true }),
	}));
	vi.doMock('@/lib/load-engine', () => ({ ensureEngine: async () => {} }));
	vi.doMock('@/lib/render-engine', () => ({
		renderMarkdown: async (_pg: unknown, _src: string, _theme: string, o?: { styles?: string }) => ({ html: HTML_FULL, css: '.engine{}', ...(o?.styles === 'flat' ? { flatCss: '.flat{}' } : {}) }),
	}));
	vi.doMock('@/playground/font-embed.js', () => ({ previewFontFaceCss: () => '' }));
	return import('./deck-render');
}

const options = { themeBase: '/palettes/', engineUrl: '/e.js', runtimeUrl: '/r.js' } as never;

beforeEach(() => {
	deckCss = (md) => (md.includes('style:') ? 'h1{color:rgb(200,30,30)}' : '');
	seenHtml.length = 0;
});

describe("buildDeckRender applies the deck's front-matter style:", () => {
	it('after the engine sheet and before the saved local-component CSS, scoped and flat', async () => {
		const { buildDeckRender } = await load();
		const r = await buildDeckRender(options, '---\nstyle: "h1{}"\n---\n# One\n', 'indaco', 'light', undefined, '.saved{}', 'flat');
		for (const sheet of [r.css, r.flatCss ?? '']) {
			const engine = Math.max(sheet.indexOf('.engine{}'), sheet.indexOf('.flat{}'));
			const deck = sheet.indexOf('h1{color:rgb(200,30,30)}');
			const saved = sheet.indexOf('.saved{}');
			expect(engine).toBeGreaterThan(-1);
			expect(deck).toBeGreaterThan(engine);
			expect(saved).toBeGreaterThan(deck);
		}
		// The scoped sheet takes the scoped pack; the flat sheet takes the text as the CLI writes it.
		expect(r.css).toContain('/* scoped */h1{');
		expect(r.flatCss).not.toContain('/* scoped */');
	});

	it('reads it against the full render, before a hidden slide leaves', async () => {
		const { buildDeckRender } = await load();
		const r = await buildDeckRender(options, '---\nstyle: "h1{}"\n---\n# One\n', 'indaco', 'light');
		expect(r.html).not.toContain('Two');
		expect(new Set(seenHtml)).toEqual(new Set([HTML_FULL]));
	});

	it('passes it through sanitizeStyleText', async () => {
		deckCss = () => 'h1{color:red}</style><script>x()</script>';
		const { buildDeckRender } = await load();
		const r = await buildDeckRender(options, '---\nstyle: "h1{}"\n---\n# One\n', 'indaco', 'light');
		expect(r.css).not.toMatch(/<\/style/i);
		expect(r.css).toContain('h1{color:red}');
	});

	it('leaves a deck with no style: with the bytes it had', async () => {
		const { buildDeckRender } = await load();
		const r = await buildDeckRender(options, '---\npalette: indaco\n---\n# One\n', 'indaco', 'light', undefined, '.saved{}');
		expect(r.css).toBe('.engine{}\n/* studio-local-components */\n.saved{}');
		const bare = await buildDeckRender(options, '# One\n', 'indaco', 'light');
		expect(bare.css).toBe('.engine{}');
	});
});
