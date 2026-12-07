// preview-sheet.ts — the default deck's build-composed preview sheet (#3644), Studio only.
//
// The docs build composes the default deck's whole preview stylesheet (Cuoio, light, HD, no math
// faces) with the engine's own ThemeStore and stages it as theme-font-urls.mjs `PREPARED_PREVIEW_FILE`
// (sync-playground-assets.mjs). The Studio's focused preview renders its first slide from it instead
// of fetching, registering and composing lattice.css plus the palette (single-slide-render.ts,
// lib/engine/index.js). It lives apart from theme-fetch.ts so the pages that never use it (the home
// page's previews, the Playground) do not carry it: studio-boot.ts loads it eagerly, and the renderer
// reaches it by dynamic import, which in the Studio resolves from the module already loaded.
//
// THE NEWCOMER'S CUT (`NEWCOMER_PREVIEW_FILE`). A first visit shows one known slide: the welcome deck's
// first. The build cuts the sheet to the style modules that slide needs (scripts/bake-studio-newcomer.mjs,
// the shipped scanner), about a fifth of the bytes, and the newcomer bake carries the same cut. A render
// of exactly that source uses it while no edit has happened; once the first slide is on screen and the user
// has paused, the whole sheet loads and every preview re-renders under it (`lattice:preview-sheet-upgrade`).
// Any other render (an edit, another slide) uses the whole sheet at once. Measured on the phone profile:
// engineering/decisions/2026-12-01-studio-styles-per-deck.md §7.

import { hashString } from '../playground/deck-preview-attrs.js';
import { materializeThemeFontUrls, NEWCOMER_PREVIEW_FILE, PREPARED_PREVIEW_FILE } from './theme-font-urls.mjs';

export type PreviewSheet = { css: string; absoluteCss: string };
type NewcomerSheet = PreviewSheet & { keys: Set<string> };

/** The event every preview listens for (single-slide-render.ts `onThemeChange`): the whole sheet has replaced the cut. */
export const PREVIEW_SHEET_UPGRADE = 'lattice:preview-sheet-upgrade';

const sheets = new Map<string, Promise<PreviewSheet | undefined>>();
const newcomerSheets = new Map<string, Promise<NewcomerSheet | undefined>>();
let upgraded = false;
let upgradeScheduled = false;
// A build-time bake renders under the cut and must never schedule the page's upgrade (it closes its module loader first).
let upgradeAllowed = true;

/** The key a newcomer sheet names a source by: the same shape as single-slide-render.ts `bakeSourceKey`. */
export function newcomerSourceKey(source: string): string {
	return `${source.length}:${hashString(source)}`;
}

function fetchSheet(themeBase: string, file: string): Promise<string> {
	return fetch(themeBase + file).then((r) => {
		if (!r.ok) throw new Error('preview sheet (' + r.status + ')');
		return r.text();
	});
}

const materialize = (template: string, themeBase: string): PreviewSheet => ({
	css: materializeThemeFontUrls(template, themeBase),
	absoluteCss: materializeThemeFontUrls(template, new URL(themeBase, document.baseURI).href),
});

/**
 * The sheet with its font URLs put back: `css` against themeBase, as the engine would compose it, and
 * `absoluteCss` against the page, for the shared Blob stylesheet (single-slide-render.ts
 * `sharedSheetHref`). Fetched once per themeBase; `undefined` when it cannot load, and the caller
 * renders the normal way.
 */
export function preparePreviewCss(themeBase: string): Promise<PreviewSheet | undefined> {
	let sheet = sheets.get(themeBase);
	if (!sheet) {
		sheet = fetchSheet(themeBase, PREPARED_PREVIEW_FILE)
			.then((template) => materialize(template, themeBase))
			.catch(() => undefined);
		sheets.set(themeBase, sheet);
	}
	return sheet;
}

/**
 * The newcomer's cut, fetched once per themeBase. Only a page that asks for it uses it (studio-boot.ts, for a
 * first visit; the bake): `previewRenderer` reads it only when this was called first. `undefined` when it cannot
 * load or names no source, and the renders use the whole sheet. `upgrade: false` (the bake) never schedules the upgrade.
 */
export function prepareNewcomerCss(themeBase: string, opts: { upgrade?: boolean } = {}): Promise<NewcomerSheet | undefined> {
	if (opts.upgrade === false) upgradeAllowed = false;
	let sheet = newcomerSheets.get(themeBase);
	if (!sheet) {
		sheet = fetchSheet(themeBase, NEWCOMER_PREVIEW_FILE)
			.then((template) => {
				const head = /^\/\*lattice-newcomer:([^*]*)\*\//.exec(template);
				const keys = new Set((head?.[1] ?? '').split(',').filter(Boolean));
				return keys.size ? { ...materialize(template, themeBase), keys } : undefined;
			})
			.catch(() => undefined);
		newcomerSheets.set(themeBase, sheet);
	}
	return sheet;
}

/**
 * Warm the sheet the next focused render will use: the newcomer's cut while it is in use, otherwise the whole
 * sheet. The renderer's prefetch calls this, so a first visit does not pull the whole sheet before its first slide.
 */
export function warmPreparedCss(themeBase: string): void {
	if (newcomerSheets.has(themeBase) && !upgraded) return;
	void preparePreviewCss(themeBase);
}

/**
 * Once the first slide is on screen and the user has paused, load the whole sheet and tell every preview to
 * render again under it. Scheduled once, by the first render that used the cut. A failed fetch still upgrades:
 * the renders then compose the sheet the normal way.
 */
function scheduleUpgrade(themeBase: string): void {
	if (upgradeScheduled || !upgradeAllowed || typeof window === 'undefined') return;
	upgradeScheduled = true;
	void import('../components/studio/first-slide').then(({ afterFirstSlideAndPause }) => {
		afterFirstSlideAndPause(() => {
			void preparePreviewCss(themeBase).then(() => {
				upgraded = true;
				window.dispatchEvent(new Event(PREVIEW_SHEET_UPGRADE));
			});
		});
	});
}

/** Test seam: forget every fetched sheet and the upgrade. */
export function __resetPreviewSheets(): void {
	sheets.clear();
	newcomerSheets.clear();
	upgraded = false;
	upgradeScheduled = false;
	upgradeAllowed = true;
}

type Rendered = { css: string };
type Render<O, R extends Rendered> = (source: string, opts: O) => Promise<R>;
/** The render, plus `tagFor`: which sheet a render of `source` would use now ('N' the newcomer's cut, '' the whole sheet). */
export type PreviewRender<O, R> = ((source: string, opts: O) => Promise<R & { absoluteCss?: string; sheetTag?: string }>) & { tagFor: (source: string) => string };

/**
 * The render the host uses when the sheet loaded: it asks the engine to use the sheet, keeps the result only
 * when the engine did (`css` is the sheet), and otherwise registers the themes (`ensureTheme`) and renders
 * the normal way. An accepted result carries `absoluteCss`, the bytes for the shared Blob stylesheet, and
 * `sheetTag`, which the host folds into its cache key and frame signature so the upgrade from the newcomer's
 * cut is a new sheet, never a patch over the old one. `undefined` when no sheet could load. Kept here, not in
 * single-slide-render.ts, so the pages that never use the sheet do not carry it.
 */
export async function previewRenderer<O, R extends Rendered>(
	themeBase: string,
	render: Render<O & { preparedPreviewCss?: { css: string } }, R>,
	ensureTheme: () => Promise<unknown>,
): Promise<PreviewRender<O, R> | undefined> {
	// The cut only when this page asked for it; then the whole sheet waits until a render needs it.
	const newcomer = newcomerSheets.has(themeBase) ? await newcomerSheets.get(themeBase) : undefined;
	if (!newcomer && !(await preparePreviewCss(themeBase))) return undefined;
	const tagFor = (source: string) => (newcomer && !upgraded && newcomer.keys.has(newcomerSourceKey(source)) ? 'N' : '');
	const run = async (source: string, opts: O) => {
		const tag = tagFor(source);
		const sheet = tag ? newcomer : await preparePreviewCss(themeBase);
		if (sheet) {
			const result = await render(source, { ...(opts as object), preparedPreviewCss: sheet } as O & { preparedPreviewCss: { css: string } });
			if (result.css === sheet.css) {
				if (tag) scheduleUpgrade(themeBase);
				return { ...result, absoluteCss: sheet.absoluteCss, sheetTag: tag };
			}
		}
		await ensureTheme();
		return render(source, opts as O & { preparedPreviewCss?: { css: string } });
	};
	return Object.assign(run, { tagFor });
}
