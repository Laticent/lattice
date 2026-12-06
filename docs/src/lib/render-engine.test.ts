// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensurePluginLibraries } from './ensure-plugin-libraries';
import { warmPreviewDrawHost } from './preview-draw-host';
import { renderMarkdown } from './render-engine';

vi.mock('./ensure-plugin-libraries', () => ({ ensurePluginLibraries: vi.fn() }));
vi.mock('./preview-draw-host', () => ({ warmPreviewDrawHost: vi.fn() }));

describe('renderMarkdown', () => {
	beforeEach(() => {
		vi.mocked(ensurePluginLibraries).mockReset().mockResolvedValue(undefined);
	});

	it('forwards source/theme/opts to PG.render and returns its result', async () => {
		const render = vi.fn().mockReturnValue({ html: '<section></section>', css: 'body{}', width: 1280, height: 720 });
		const PG = { render, addThemes: vi.fn(), hasTheme: vi.fn() };
		const result = await renderMarkdown(PG, '# hi', 'indaco', { baseUrl: 'https://example.test/samples/' });
		expect(render).toHaveBeenCalledWith('# hi', 'indaco', { baseUrl: 'https://example.test/samples/' });
		expect(result).toEqual({ html: '<section></section>', css: 'body{}', width: 1280, height: 720 });
	});

	// A scan renders HTML nobody sees. Warming would reopen a draw frame the preview closed after its modules
	// failed (draw-frame-preview.spec.ts), so the Studio's web-images scan passes `warmDraw: false`.
	it('warms the draw host for a diagram deck, unless the caller says the render is a scan', async () => {
		const PG = { render: vi.fn().mockReturnValue({ html: '', css: '' }), addThemes: vi.fn(), hasTheme: vi.fn() };
		const deck = '# x\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
		vi.mocked(warmPreviewDrawHost).mockClear();
		await renderMarkdown(PG, deck, 'indaco');
		expect(warmPreviewDrawHost).toHaveBeenCalledWith('mermaid');
		vi.mocked(warmPreviewDrawHost).mockClear();
		await renderMarkdown(PG, deck, 'indaco', { warmDraw: false });
		expect(warmPreviewDrawHost).not.toHaveBeenCalled();
	});

	it('works with opts omitted', async () => {
		const render = vi.fn().mockReturnValue({ html: '', css: '' });
		const PG = { render, addThemes: vi.fn(), hasTheme: vi.fn() };
		await renderMarkdown(PG, '# hi', 'indaco');
		expect(render).toHaveBeenCalledWith('# hi', 'indaco', undefined);
	});

	// The docs render chokepoint runs the SAME auto-glossary transform the CLI export does
	// (#920), so a `glossary: auto` deck grows its reference-appendix slide live in the Studio.
	it('appends the auto-glossary slide on `glossary: auto` before handing source to PG.render', async () => {
		const render = vi.fn().mockReturnValue({ html: '', css: '' });
		const PG = { render, addThemes: vi.fn(), hasTheme: vi.fn() };
		const src = '---\nglossary: auto\nterms:\n  ARR: { expansion: annual recurring revenue, definition: "Recurs yearly." }\n---\n\n# Deck\n';
		await renderMarkdown(PG, src, 'indaco');
		const forwarded = render.mock.calls[0][0] as string;
		expect(forwarded).toContain('<!-- @meta{layout=glossary} -->');
		expect(forwarded).toContain('- ARR\n  - Recurs yearly.');
	});

	it('is a byte-identical no-op for a deck without `glossary: auto`', async () => {
		const render = vi.fn().mockReturnValue({ html: '', css: '' });
		const PG = { render, addThemes: vi.fn(), hasTheme: vi.fn() };
		const src = '---\nterms:\n  ARR: { expansion: annual recurring revenue, definition: "Recurs yearly." }\n---\n\n# Deck\n';
		await renderMarkdown(PG, src, 'indaco');
		expect(render.mock.calls[0][0]).toBe(src); // unchanged — no opt-in
	});

	it('turns a synchronous throw from PG.render into a rejected promise', async () => {
		const PG = {
			render: vi.fn(() => {
				throw new Error('boom');
			}),
			addThemes: vi.fn(),
			hasTheme: vi.fn(),
		};
		await expect(renderMarkdown(PG, '# hi', 'indaco')).rejects.toThrow('boom');
	});

	it('hands the plugin-library loader the source it is about to render', async () => {
		const PG = { render: vi.fn().mockReturnValue({ html: '', css: '' }), addThemes: vi.fn(), hasTheme: vi.fn() };
		await renderMarkdown(PG, '# Plain deck\n\nNo formulas here.\n', 'indaco');
		expect(ensurePluginLibraries).toHaveBeenCalledWith('# Plain deck\n\nNo formulas here.\n');
	});

	it('awaits the plugin libraries before rendering', async () => {
		const calls: string[] = [];
		vi.mocked(ensurePluginLibraries).mockImplementation(async () => {
			calls.push('libraries-loaded');
		});
		const render = vi.fn(() => {
			calls.push('rendered');
			return { html: '', css: '' };
		});
		const PG = { render, addThemes: vi.fn(), hasTheme: vi.fn() };
		await renderMarkdown(PG, 'Inline $a^2$ math.\n', 'indaco');
		expect(calls).toEqual(['libraries-loaded', 'rendered']); // the load completes BEFORE the render runs
	});
});
