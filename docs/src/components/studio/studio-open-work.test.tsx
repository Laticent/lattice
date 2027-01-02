// What opening things in the Studio may DO, counted as work and never as time, so no machine's speed decides these tests.
// Each one is a freeze that was measured and fixed: engineering/decisions/2026-12-27-studio-open-freezes.md.
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAuthoring } from '@/playground/authoring-door.js';

const work = vi.hoisted(() => ({ renders: 0, fail: false, docs: 0, split: [] as string[], task: 0, sheetTask: -1 }));

vi.mock('@/lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => 'math', fetch: async () => '' }),
}));
vi.mock('@/lib/load-engine', () => ({ ensureEngine: async () => {} }));
vi.mock('@/lib/render-engine', () => ({
	renderMarkdown: async (_pg: unknown, source: string, _theme: string, opts?: { lateSheet?: boolean }) => {
		work.renders++;
		if (source === '# two tasks' && opts?.lateSheet) return { html: '<section></section>', css: '', restyle: () => { work.sheetTask = work.task; return '.late{}'; } };
		if (work.fail) throw new Error('engine');
		return { html: '<section data-feybon-slide="1" id="1"><h1>One</h1></section>', css: '.engine{background:url(https://cdn.example.org/x.png)}', width: 1280, height: 720 };
	},
}));
vi.mock('@laticent/squadra', async (original) => {
	const real = await original<typeof import('@laticent/squadra')>();
	return { ...real, nextTask: async () => { await real.nextTask(); work.task++; } };
});
vi.mock('@/playground/font-embed.js', () => ({ previewFontFaceCss: () => '' }));
vi.mock('./present/stage-window.js', async (original) => {
	const real = await original<typeof import('./present/stage-window.js')>();
	return { ...real, buildStageDoc: (o: Parameters<typeof real.buildStageDoc>[0]) => { work.docs++; return real.buildStageDoc(o); } };
});
vi.mock('./read-aloud', async (original) => {
	const real = await original<typeof import('./read-aloud')>();
	return { ...real, spokenSentencesPerSlide: (...a: Parameters<typeof real.spokenSentencesPerSlide>) => { work.split.push(...a[0]); return real.spokenSentencesPerSlide(...a); } };
});
vi.mock('@/components/DeckPreview', () => ({ default: () => <div data-testid="dp" /> }));

import { liveDeckRender } from './deck-render';
import { PresentOverlay } from './PresentOverlay';
import { createDockSlot, SettingsDock } from './settings-dock';
import { buildStageDocument } from './studio-stage';

const options = { themeBase: '/palettes/', engineUrl: '/e.js', runtimeUrl: '/r.js' } as never;

beforeAll(() => loadAuthoring());
beforeEach(() => {
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { addThemes: () => {}, hasTheme: () => true, deckStyleCss: () => '' };
	Object.assign(work, { renders: 0, fail: false, docs: 0, split: [], task: 0, sheetTask: -1 });
});
afterEach(() => localStorage.clear());

describe('the deck Present renders', () => {
	it('is rendered once for the same deck and look, and again when either changes', async () => {
		const ask = (source: string, palette = 'indaco', css = '') => liveDeckRender(options, source, palette, 'light', undefined, css);
		const [a, b] = await Promise.all([ask('# memo'), ask('# memo')]);
		expect(b).toBe(a);
		expect(work.renders).toBe(1);
		await ask('# memo, edited');
		await ask('# memo, edited', 'cuoio');
		await ask('# memo, edited', 'cuoio', '/* a photo changed */');
		expect(work.renders).toBe(4);
	});

	it('draws its slides and composes its sheet in two tasks', async () => {
		expect((await liveDeckRender(options, '# two tasks', 'indaco', 'light')).css).toContain('.late{}');
		expect(work.sheetTask).toBe(1);
	});

	it('is asked for again after a render that failed', async () => {
		work.fail = true;
		await expect(liveDeckRender(options, '# fails', 'indaco', 'light')).rejects.toThrow('engine');
		work.fail = false;
		await expect(liveDeckRender(options, '# fails', 'indaco', 'light')).resolves.toBeTruthy();
	});

	// The loaders let a render go on without a file that did not arrive, so that render is not one to keep.
	const page = window as unknown as { FeybonPlayground: Record<string, unknown>; __feybonLibraryReady?: Record<string, boolean> };
	it.each([
		['the math library', '# $x^2$', () => { delete page.__feybonLibraryReady; }, () => { page.__feybonLibraryReady = { katex: true }; }],
		['a code language', '```powershell\nls\n```', () => { page.FeybonPlayground.missingLanguages = () => ['powershell']; }, () => { page.FeybonPlayground.missingLanguages = () => []; }],
	])('is drawn again when %s did not load, and kept once it has', async (_what, source, lost, arrived) => {
		const ask = async () => {
			await liveDeckRender(options, source, 'indaco', 'light');
			await new Promise((r) => setTimeout(r)); // the check that follows a render
		};
		lost();
		await ask();
		await ask();
		expect(work.renders).toBe(2);
		arrived();
		await ask();
		await ask();
		expect(work.renders).toBe(3);
		delete page.__feybonLibraryReady;
	});
});

describe('the Stage document', () => {
	const build = (source: string, o: { css?: string; token?: string } = {}) => buildStageDocument(options, source, 1, 'indaco', undefined, o.css, undefined, o.token ?? 't');

	it('is kept for a reopen on an unchanged deck, and rebuilt for an edit or a new window token', async () => {
		const first = await build('# stage');
		expect((await build('# stage')).doc).toBe(first.doc);
		expect(work.docs).toBe(1);
		await build('# stage, edited');
		await build('# stage, edited', { token: 'other' });
		expect(work.docs).toBe(3);
	});

	it('is rebuilt when the device tier settles after the first build', async () => {
		const first = await build('# tier');
		document.documentElement.setAttribute('data-device-tier', 'lite');
		try {
			expect((await build('# tier')).doc).not.toBe(first.doc);
		} finally {
			document.documentElement.removeAttribute('data-device-tier');
		}
	});

	// Allowing a site allows its subdomains too, unless the deck names one the reader did not allow (subresource-csp.mjs).
	it('reads the CSS a person wrote for refused web addresses, and not the engine sheet', async () => {
		const policy = async (source: string, css: string) => {
			const { doc } = await buildStageDocument(options, source, 1, 'indaco', undefined, css, undefined, 't', ['https://example.org']);
			return doc.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? '';
		};
		// The engine sheet above names cdn.example.org: it is ours, so nobody reads its 1.5 MB for it.
		expect(await policy('# plain', '.a{color:red}')).toContain('https://*.example.org');
		const refused = await policy('# beacon', '.a{background:url(https://beacon.example.org/a.png)}');
		expect(refused).toContain('https://example.org');
		expect(refused).not.toContain('https://*.example.org');
	});
});

it('Present splits no slide far from the one it opens on into sentences', async () => {
	const slides = Array.from({ length: 40 }, (_, i) => `# Slide ${i + 1}\n\nLine ${i + 1} has words. And a second sentence.`);
	render(<PresentOverlay open onClose={() => {}} options={options} slides={slides} />);
	expect(await screen.findByRole('dialog', { name: 'Present' })).toBeTruthy();
	expect(work.split.length).toBeLessThanOrEqual(8);
});

it('the settings dock does not render its content again when the column arrives', () => {
	let renders = 0;
	const Body = () => { renders++; return <p>Body</p>; };
	const slot = createDockSlot();
	const box = document.createElement('div');
	render(<SettingsDock shown slot={slot} container={box}><Body /></SettingsDock>);
	const column = document.createElement('div');
	column.getBoundingClientRect = () => ({ top: 20, left: 40, width: 320, height: 600 }) as DOMRect;
	act(() => slot.ref(column));
	expect(renders).toBe(1);
	expect(document.querySelector<HTMLElement>('[data-settings-dock]')?.style.cssText).toContain('width: 320px');
});
