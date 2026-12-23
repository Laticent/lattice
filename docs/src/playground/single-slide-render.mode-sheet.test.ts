// A light/dark toggle in the Studio must not swap the shared sheet. Every `palettes/*-dark` is its base plus one
// `color-scheme: dark` rule, so `splitModeRule` takes that rule out of the sheet and the frame carries it in
// `<style id="lattice-sheet-mode">`, right after the sheet link. Measured before: 252 ms a toggle at 4x CPU, the
// whole ~1.5 MB sheet parsed again (docs/scripts/frame-bench.mjs, 2026-12-06).
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/render-engine', () => ({ renderMarkdown: vi.fn() }));
vi.mock('../lib/preview-sheet', () => ({ preparePreviewCss: async () => undefined, previewRenderer: async () => undefined }));
vi.mock('../lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: async () => {} }),
}));
vi.mock('./font-embed.js', () => ({ previewFontFaceCss: () => '' }));

import { renderMarkdown } from '../lib/render-engine';
import { __resetLiveRenderersForTest, clearDeckMemo, clearSliceCache, createSingleSlideRenderer, splitModeRule } from './single-slide-render';

const ROOT = join(__dirname, '..', '..', '..');
const THEMES = join(ROOT, 'palettes');
const RULE = 'article.lattice > :where(section):not([\\20 root]){color-scheme:dark}';

describe('splitModeRule on the real palettes', () => {
	const engine = createRequire(import.meta.url)(join(ROOT, 'lib', 'engine', 'index.js')) as {
		render: (md: string, theme: string) => Promise<{ css: string }>;
		addThemes: (t: { name: string; css: string }[]) => void;
	};
	const names = readdirSync(THEMES).filter((n) => {
		try {
			readFileSync(join(THEMES, n, `${n}.css`));
			return true;
		} catch {
			return false;
		}
	});
	// A small stand-in for lattice.css: the split depends on how a `-dark` wrapper composes, not on the base's rules.
	// It carries `color-scheme` rules of its own, as the real base does, ahead of the palette.
	const base = 'section.divider:not(.light){color-scheme:dark}\nsection.color-light{color-scheme:light}\nsection{padding:1rem}\n';
	engine.addThemes([{ name: 'lattice', css: base }, ...names.map((name) => ({ name, css: readFileSync(join(THEMES, name, `${name}.css`), 'utf8') }))]);
	const pairs = names.filter((n) => n.endsWith('-dark') && names.includes(n.slice(0, -5)));

	it('finds the dark palettes', () => {
		expect(pairs.length, 'no -dark palettes found').toBeGreaterThanOrEqual(10);
	});

	it.each(pairs)('%s shares its light twin’s sheet, and only it carries the mode rule', async (dark) => {
		const light = dark.slice(0, -5);
		const [l, d] = await Promise.all([engine.render('# x', light), engine.render('# x', dark)]);
		expect(d.css, 'the dark sheet IS different whole: the reason for the split').not.toBe(l.css);
		const sl = splitModeRule(l.css);
		const sd = splitModeRule(d.css);
		expect(sl.mode, 'a light palette has no mode rule to split').toBe('');
		expect(sd.mode).toMatch(/color-scheme\s*:\s*dark/);
		expect(sd.ident, 'the sheets differ beyond the mode rule and blank lines').toBe(sl.ident);
	});
});

describe('splitModeRule leaves the sheet whole when moving the rule could change the cascade', () => {
	it('splits a top-level rule with no color-scheme after it', () => {
		const s = splitModeRule(`a{color:red}\n\n${RULE}\n\nb{--x:1}`);
		expect(s.mode).toBe(RULE);
		expect(s.sheet).toBe('a{color:red}\n\n\n\nb{--x:1}');
	});

	it('does not split when a later rule sets color-scheme', () => {
		const s = splitModeRule(`${RULE}section.x{color-scheme:light}`);
		expect(s.mode).toBe('');
		expect(s.sheet).toBe(`${RULE}section.x{color-scheme:light}`);
	});

	it('does not split a rule inside an at-rule', () => {
		const css = `@media print{${RULE}}b{--x:1}`;
		expect(splitModeRule(css).mode).toBe('');
	});

	it('does not split a rule inside a comment', () => {
		const css = `/* ${RULE} */b{--x:1}`;
		expect(splitModeRule(css).mode).toBe('');
	});

	it('reads a brace inside a string as text', () => {
		const s = splitModeRule(`a::before{content:"{"}${RULE}`);
		expect(s.mode).toBe(RULE);
	});

	it('keeps a blank-line run after a backslash in the identity', () => {
		expect(splitModeRule('a{content:"x\\\n\ny"}').ident).toBe('a{content:"x\\\n\ny"}');
		expect(splitModeRule('a{}\n\n\nb{}').ident).toBe('a{}\nb{}');
	});
});

describe('the frame carries the mode rule beside one shared sheet', () => {
	const HTML = '<article class="lattice"><section class="form" id="1"><div class="cell-stage"><h1>One</h1></div></section></article>';
	let minted: string[] = [];
	beforeEach(() => {
		(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
			observe = vi.fn();
			unobserve = vi.fn();
			disconnect = vi.fn();
		};
		(window as unknown as { LatticePlayground: unknown }).LatticePlayground = { hasTheme: () => false, addThemes: () => {} };
		(renderMarkdown as unknown as ReturnType<typeof vi.fn>).mockReset();
		clearDeckMemo();
		clearSliceCache();
		__resetLiveRenderersForTest();
		document.body.innerHTML = '';
		minted = [];
		let n = 0;
		(URL as unknown as { createObjectURL: () => string }).createObjectURL = () => {
			const u = `blob:mode/${++n}`;
			minted.push(u);
			return u;
		};
		(URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
	});

	let tileN = 0;
	async function tileDoc(css: string): Promise<string> {
		(renderMarkdown as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => ({ html: HTML, css }));
		const host = document.createElement('figure');
		document.body.appendChild(host);
		await createSingleSlideRenderer({ themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' }).renderInto(host, `mode ${++tileN}`, false, undefined, undefined, undefined, '.mine{color:red}');
		return host.querySelector('iframe')?.getAttribute('srcdoc') ?? '';
	}

	it('a palette and its dark twin get one url, and the dark frame carries the rule after the link', async () => {
		const stem = `.m${Date.now()}{--a:1}\n`.padEnd(4000, ' ');
		const light = `${stem}\n\nz{--g:1}`;
		const dark = `${stem}\n\n\n\n${RULE}\n\nz{--g:1}`;
		const docL = await tileDoc(light);
		const docD = await tileDoc(dark);
		expect(minted.length, 'the dark twin minted its own sheet').toBe(1);
		for (const d of [docL, docD]) expect(d).toContain(`<link id="lattice-sheet" rel="stylesheet" href="${minted[0]}">`);
		const mode = (d: string) => d.slice(d.indexOf('<style id="lattice-sheet-mode">'), d.indexOf('</style>', d.indexOf('<style id="lattice-sheet-mode">')));
		expect(mode(docL)).toBe('<style id="lattice-sheet-mode">');
		expect(mode(docD)).toBe(`<style id="lattice-sheet-mode">${RULE}`);
		// The order the cascade depends on: frame box, sheet, mode rule, author CSS.
		const at = (id: string) => docD.indexOf(id);
		expect(at('<style id="lattice-frame">')).toBeLessThan(at('<link id="lattice-sheet"'));
		expect(at('<link id="lattice-sheet"')).toBeLessThan(at('<style id="lattice-sheet-mode">'));
		expect(at('<style id="lattice-sheet-mode">')).toBeLessThan(at('<style id="lattice-theme">'));
	});

	it('inlines the whole sheet, rule included, where object urls are unavailable', async () => {
		(URL as unknown as { createObjectURL: unknown }).createObjectURL = undefined;
		const dark = `.n${Date.now()}{--a:1}\n${RULE}`;
		const doc = await tileDoc(dark);
		expect(doc).toContain(`<style id="lattice-sheet">${dark}</style><style id="lattice-sheet-mode"></style>`);
	});
});
