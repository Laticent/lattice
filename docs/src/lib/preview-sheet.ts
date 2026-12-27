// preview-sheet.ts: the stylesheet the newcomer bake names (components/studio/newcomer-bake.ts), Studio only.
//
// The bake is the welcome deck's first slide, written before the engine loads, so nothing on the page can compose its sheet
// yet. The docs build composes it whole (Cuoio, light, HD) with the engine's own ThemeStore and stages it as
// theme-font-urls.mjs `PREPARED_PREVIEW_FILE`. Every other render composes from the packed base (theme-fetch.ts).

import { materializeThemeFontUrls, PREPARED_PREVIEW_FILE } from './theme-font-urls.mjs';

const sheets = new Map<string, Promise<string | undefined>>();

declare global {
	interface Window {
		/** studio.astro's head seed: this page's preview sheet, fetched beside a light newcomer's bake (newcomer-bake.ts);
		 *  null when it did not load. The Studio has one theme base, so it is that file. Taken once. */
		__studioPreparedSheet?: Promise<string | null>;
	}
}

/**
 * The sheet with its font URLs put back against themeBase, as the engine would compose it. Fetched once per themeBase, or
 * taken from the head seed's fetch when it started one; `undefined` when it cannot load, and nothing is adopted.
 */
export function preparePreviewCss(themeBase: string): Promise<string | undefined> {
	let sheet = sheets.get(themeBase);
	if (!sheet) {
		const seeded = window.__studioPreparedSheet;
		window.__studioPreparedSheet = undefined;
		// A sheet that did not load is null, and putting its font URLs back throws: the catch below makes it `undefined`.
		sheet = (seeded ?? fetch(themeBase + PREPARED_PREVIEW_FILE).then((r) => (r.ok ? r.text() : null)))
			.then((template) => materializeThemeFontUrls(template as string, themeBase))
			.catch(() => undefined);
		sheets.set(themeBase, sheet);
	}
	return sheet;
}

/** Test seam: forget every fetched sheet. */
export function __resetPreviewSheets(): void {
	sheets.clear();
}
