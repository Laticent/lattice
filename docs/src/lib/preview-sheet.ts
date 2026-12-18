// preview-sheet.ts — the default deck's build-composed preview sheet (#3644), Studio only.
//
// The docs build composes the default deck's whole preview stylesheet (Cuoio, light, HD, no math
// faces) with the engine's own ThemeStore and stages it as theme-font-urls.mjs `PREPARED_PREVIEW_FILE`
// (sync-playground-assets.mjs). The Studio's focused preview renders its first slide from it instead
// of fetching, registering and composing lattice.css plus the palette (single-slide-render.ts,
// lib/engine/index.js). It lives apart from theme-fetch.ts so the pages that never use it (the home
// page's previews, the Playground) do not carry it: studio-boot.ts loads it eagerly, and the renderer
// reaches it by dynamic import, which in the Studio resolves from the module already loaded.

import { materializeThemeFontUrls, PREPARED_PREVIEW_FILE } from './theme-font-urls.mjs';

export type PreviewSheet = { css: string; absoluteCss: string };

const sheets = new Map<string, Promise<PreviewSheet | undefined>>();

declare global {
	interface Window {
		/** studio.astro's head seed: this page's preview sheet, fetched beside a light newcomer's bake (newcomer-bake.ts);
		 *  null when it did not load. The Studio has one theme base, so it is that file. Taken once. */
		__studioPreparedSheet?: Promise<string | null>;
	}
}

/**
 * The sheet with its font URLs put back: `css` against themeBase, as the engine would compose it, and
 * `absoluteCss` against the page, for the shared Blob stylesheet (single-slide-render.ts
 * `sharedSheetHref`). Fetched once per themeBase, or taken from the head seed's fetch when it started
 * one; `undefined` when it cannot load, and the caller renders the normal way.
 */
export function preparePreviewCss(themeBase: string): Promise<PreviewSheet | undefined> {
	let sheet = sheets.get(themeBase);
	if (!sheet) {
		const seeded = window.__studioPreparedSheet;
		window.__studioPreparedSheet = undefined;
		// A sheet that did not load is null, and putting its font URLs back throws: the catch below makes it `undefined`.
		sheet = (seeded ?? fetch(themeBase + PREPARED_PREVIEW_FILE).then((r) => (r.ok ? r.text() : null)))
			.then((template) => ({
				css: materializeThemeFontUrls(template as string, themeBase),
				absoluteCss: materializeThemeFontUrls(template as string, new URL(themeBase, document.baseURI).href),
			}))
			.catch(() => undefined);
		sheets.set(themeBase, sheet);
	}
	return sheet;
}

/** Test seam: forget every fetched sheet. */
export function __resetPreviewSheets(): void {
	sheets.clear();
}

type Rendered = { css: string };
type Render<O, R extends Rendered> = (source: string, opts: O) => Promise<R>;

/**
 * The render the host uses when the sheet loaded: it asks the engine to use the sheet, keeps the result only
 * when the engine did (`css` is the sheet, or the sheet and the dark rule after it), and otherwise registers the themes (`ensureTheme`) and renders
 * the normal way. An accepted result carries `absoluteCss`, the bytes for the shared Blob stylesheet.
 * `undefined` when the sheet could not load. Kept here, not in single-slide-render.ts, so the pages that
 * never use the sheet do not carry it.
 */
export async function previewRenderer<O, R extends Rendered>(
	themeBase: string,
	render: Render<O & { preparedPreviewCss?: { css: string } }, R>,
	ensureTheme: () => Promise<unknown>,
): Promise<Render<O, R & { absoluteCss?: string }> | undefined> {
	const sheet = await preparePreviewCss(themeBase);
	if (!sheet) return undefined;
	return async (source, opts) => {
		const result = await render(source, { ...(opts as object), preparedPreviewCss: sheet } as O & { preparedPreviewCss: { css: string } });
		// The sheet as it came, or (the dark twin, `cuoio-dark`) the sheet with the engine's one dark rule after it. The
		// shared Blob takes `absoluteCss` without its mode rule either way (single-slide-render.ts `sharedSheetHref`).
		if (result.css.startsWith(sheet.css)) return { ...result, absoluteCss: sheet.absoluteCss };
		await ensureTheme();
		return render(source, opts as O & { preparedPreviewCss?: { css: string } });
	};
}
