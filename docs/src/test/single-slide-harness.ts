// The stubs a single-slide-render test needs, in one place. jsdom has no ResizeObserver, and the renderer reaches the
// engine, the preview sheet, the theme fetcher and the font embed, none of which a unit test should load. Each mock is a
// factory for `vi.mock`, which hoists above imports, so a test loads this module inside the factory:
//   vi.mock('../lib/theme-fetch', async () => (await import('@/test/single-slide-harness')).themeFetchMock);

import { vi } from 'vitest';

export const renderEngineMock = { renderMarkdown: vi.fn() };
export const previewSheetMock = { preparePreviewCss: async () => undefined, previewRenderer: async () => undefined };
export const themeFetchMock = {
	createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: async () => {} }),
};
export const fontEmbedMock = { previewFontFaceCss: () => '' };

/** Give jsdom a ResizeObserver that observes nothing. */
export function stubResizeObserver(): void {
	(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
		observe = vi.fn();
		unobserve = vi.fn();
		disconnect = vi.fn();
	};
}
