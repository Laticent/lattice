// THE FULL-DECK RENDER every export and reading surface starts from (`buildDeckRender`), with the engine and theme
// set-up it needs. Its own module, out of share-export.ts, so the lazy surfaces that build on it (narration-projection.ts,
// article-projection.ts) read it without importing share-export.ts back: a cycle the quality gate's no-circular rule
// refuses. share-export.ts re-exports the public half, so its callers are unchanged.

import { splitSections } from '@laticent/ordito';
import { nextTask } from '@laticent/squadra';
import { fenceGrammarsMissing } from '@/lib/ensure-hljs-language';
import { pluginDataMissing } from '@/lib/ensure-plugin-data';
import { pluginLibrariesFor, pluginLibrariesReady } from '@/lib/ensure-plugin-libraries';
import { ensureEngine } from '@/lib/load-engine';
import type { FeybonPlaygroundEngine } from '@/lib/playground-global';
import { pluginsUsed } from '@/lib/plugin-use';
import { renderMarkdown } from '@/lib/render-engine';
import { createThemeFetcher } from '@/lib/theme-fetch';
import { FACED_PLUGINS } from '@/lib/theme-font-urls.mjs';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import * as hiddenSlides from '../../../../lib/core/hidden-slides.mjs';
import { sanitizeStyleText } from '../../../../lib/core/sanitize-style-text.mjs';
import { unwrapFlatSheet } from '../../../../lib/export/unwrap-flat-sheet.mjs';
import { samplesBaseFor } from '../../lib/samples-base';
import type { OverflowMarker } from './studio-store';

/**
 * The extra CSS as an export writes it: the code-package stamp's per-page nonce taken out (code-packages/door.ts
 * `STAMP_NONCE`), so the same deck exports the same text after a reload (#3292). The nonce only tells a preview render
 * its own stamp from look-alike text; nothing reads it in an exported file.
 */
export function withoutStampNonce(css: string): string {
	return css.replace(/\/\* feybon code packages [0-9a-z]+: /g, '/* feybon code packages: ');
}


// `window.FeybonPlayground` is declared once, canonically, in playground-global.d.ts.
export type PG = FeybonPlaygroundEngine;

/** The `render` object the image exporters (exportPdf/exportPptx) consume. */
export type DeckRender = {
	html: string;
	/** 0-based positions of the slides the author hid (`<!-- hide -->`), already removed from `html`. A caller holding a
	 *  list keyed by slide position drops the same entries (`shownOnly`), so every export leaves a hidden slide out
	 *  and keeps each comment and note with its own slide (engineering/decisions/2026-11-06-hidden-slides.md). */
	hidden?: number[];
	css: string;
	mode: 'light' | 'dark';
	geom: { w: number; h: number };
	runtimeUrl: string;
	fontCss: string;
	// No Mermaid URL: the capture frame's runtime loads the diagram library (the Mermaid
	// plugin's payload) from beside `runtimeUrl` — our own origin, never a third party at
	// export time (engineering/decisions/2026-09-03-self-hosted-runtime-deps.md).
	/** Local dagre URL (`<assetBase>feybon-dagre.js`), so a state chart that BRANCHES
	 *  is laid out rather than falling back to the numbered column. Absent → no tag is
	 *  injected and the machine renders as a column — a different layout, not a missing
	 *  one, which is why lib/runtime/index.js says so on the console. Split out of the
	 *  runtime bundle because inlining it put 25.9 KiB gzipped on every reader of every
	 *  deck for an engine only a branching machine uses. */
	dagreUrl?: string;
	/** Who a clipped slide's marker speaks to in the exported file (lib/core/resolve-overflow-marker.js). Set by the export entry points, never by `buildDeckRender`: the Studio's own measuring and reading views stay on the authoring default. */
	overflowMarker?: OverflowMarker;
	/** The engine's FLAT pack (`styles: 'flat'`), wrapper-stripped, with the local layout
	 *  CSS after it. Present only when the caller asked for the flat mode — a host that shows
	 *  slide content outside a slide (the Reading view). */
	flatCss?: string;
	/** Web origins the reader allowed this deck's images to load from (trio follow-up 11),
	 *  from `SingleSlideOptions.webOrigins`. The capture frame and the print document load
	 *  those and export every other web image as the placeholder. */
	webOrigins?: string[];
	/** The part of `css` the deck's author wrote (its `style:`), for a reader that asks what the author's rules fetch and
	 *  must not walk the engine's 1.5 MB to find out. */
	authorCss?: string;
};

/** The bound `ensureTheme` puts its own waits under: none for the live surfaces, `exportStep` for an export. */
export type StepBound = <T>(step: string, work: () => Promise<T>) => Promise<T>;
export const unbounded: StepBound = (_step, work) => work();

export function pg(): PG | undefined {
	return typeof window !== 'undefined' ? window.FeybonPlayground : undefined;
}

/** Ensure the engine bundle is loaded (no-op once present). */
export async function ensureReady(options: SingleSlideOptions): Promise<PG> {
	if (!pg() && options.engineUrl) await ensureEngine(options.engineUrl);
	const PG = pg();
	if (!PG) throw new Error('engine not ready — try again in a moment');
	return PG;
}

/** An in-memory theme (a saved Foundry library theme) — registered, not fetched. */
export type ExtraTheme = { name: string; css: string };

/**
 * Register the theme to render with and return its name. A saved library theme
 * (`extra`) has no on-disk CSS, so we register the raw CSS into the engine; a
 * built-in palette is fetched (+ its dark companion) by name as before.
 */
export async function ensureTheme(options: SingleSlideOptions, palette: string, mode: 'light' | 'dark', extra?: ExtraTheme, source?: string, step: StepBound = unbounded): Promise<string> {
	const PG = pg();
	// A plugin's faces (the math plugin's) are stripped from the registered base until something asks for them
	// (2026-08-17 loading audit §9.6). The EXPORT path composes from that same registered
	// base — `renderMarkdown` → `ThemeStore.cssFor` → `byName.get('feybon')` — so without
	// this an exported PDF/PPTX/player could carry math laid out in FALLBACK metrics. That
	// is a change to exported artifact BYTES, which CLAUDE.md makes a stop-and-show gate,
	// so it must not depend on a live preview having happened to warm the faces first.
	// Each plugin's own `detect`, as the render's library gate asks it (plugin-use.ts).
	const faced = source ? pluginsUsed(source, FACED_PLUGINS) : [];
	if (faced.length) {
		// A fetch that FAILS is swallowed, as before (the output falls back); one that never answers ends under the bound.
		await step('load the math fonts', () => createThemeFetcher(options.themeBase).ensurePluginFaces(faced).catch(() => {}));
	}
	if (extra) {
		// ALWAYS (re-)register so an edited theme re-saved under the same name
		// exports with the current CSS (addThemes overwrites by name); a hasTheme
		// guard would silently export the stale theme.
		if (PG) PG.addThemes([{ name: extra.name, css: extra.css }]);
		return extra.name;
	}
	const themes = createThemeFetcher(options.themeBase);
	await step('load the theme', () => themes.ensure(palette, mode));
	return mode === 'dark' && PG?.hasTheme(`${palette}-dark`) ? `${palette}-dark` : palette;
}

/**
 * The render option that lets an EXPORT show the deck's Library photos: a name → `data:` URI map for
 * the photos `source` names. Empty for a deck that names none, which never loads the registry. A
 * `blob:` URL from the live preview is not usable in a file or a capture frame (media-urls.ts).
 */
export async function assetOpts(source: string): Promise<{ assetUrls?: Record<string, string>; assetAlts?: Record<string, string>; imageSize?: (url: string, ref?: string) => { w: number; h: number } | null }> {
	if (!/\basset:[a-z0-9]/i.test(source)) return {};
	try {
		const { altsFor, dataUrlsFor, ensureAssetImageSize } = await import('./media-urls');
		const assetUrls = await dataUrlsFor(source);
		return { assetUrls, assetAlts: await altsFor(source), imageSize: await ensureAssetImageSize() };
	} catch (e) {
		// An EMPTY map, not none: with none the Studio's render hook would fill in the preview's `blob:` URLs,
		// which die with the tab. With an empty map every photo is drawn as the missing-image stand-in.
		console.warn('feybon: could not read the Library photos for an export', e);
		return { assetUrls: {} };
	}
}

/**
 * How a full-deck render carries the deck's Library photos (`asset:<name>`).
 *   · `'inline'` (the default) — as `data:` URIs, the bytes in the markup. Every surface that leaves the
 *     tab or is captured needs this: a file (PDF, PowerPoint, images, the webpage player, print) and its
 *     capture frame (`assetOpts`).
 *   · `'live'` — as the Studio's own `blob:` URLs, through the render hook every preview already uses
 *     (asset-render-hook.ts). For a surface that stays in this tab, on this origin, and never writes a
 *     file: the Stage window, the Reading view, the narration script, Mastro's fit check. 18 phone
 *     photos are a 32.8 MB `data:` document and a 0.2 MB `blob:` one; inline, the narration script alone
 *     sanitized all of it each time Present opened (engineering/decisions/2026-11-11-deferred-asset-bytes.md §3).
 */
export type DeckPhotos = 'inline' | 'live';

export async function buildDeckRender(
	options: SingleSlideOptions,
	source: string,
	palette: string,
	mode: 'light' | 'dark',
	extra?: ExtraTheme,
	extraCss?: string,
	styles: 'scoped' | 'flat' = 'scoped',
	photos: DeckPhotos = 'inline',
	/** Draw the slides and compose the sheet in two tasks, so a press between them is answered. */
	inTwoTasks = false,
): Promise<DeckRender> {
	const PG = await ensureReady(options);
	const theme = await ensureTheme(options, palette, mode, extra, source);
	const out = await renderMarkdown(PG, source, theme, { samplesUrl: samplesBaseFor(options.themeBase), ...(photos === 'inline' ? await assetOpts(source) : {}), ...(styles === 'flat' ? { styles } : {}), ...(inTwoTasks ? { lateSheet: true } : {}) });
	if (inTwoTasks) await nextTask();
	const sheet = inTwoTasks && out.restyle ? out.restyle() : out.css;
	const { previewFontFaceCss } = await loadDeckRenderFonts();
	// Every surface built from this render is a reader's view (an export, the print panel, the Article, narration), so a
	// hidden slide leaves here, once, off the engine's own mark.
	const shown = hiddenSlides.withoutHiddenSlides(out.html, splitSections);
	// The deck's front-matter `style:`, as the CLI export writes it (`exportGlobalCss` through the engine bundle), sits
	// after the theme and before the saved local-component CSS: the CLI's order (engineering/decisions/2026-12-22-positional-css.md
	// §3b). Read against the full render, so a hidden slide still counts for a positional rule and its pane classes count.
	// In-slide `<style>` tags never reach it. '' for a deck with no `style:`, whose css keeps its bytes.
	// `css` is the scoped sheet, so the author's rules are raised as it is, to rank against the theme as they do in the CLI;
	// `flatCss` keeps the CLI's own shape, the text as written after the flat sheet (lib/export/author-css.js `deckStyleCss`).
	const deckPart = (scoped: boolean) => {
		const text = sanitizeStyleText(PG.deckStyleCss?.(source, out.html, { scoped }) ?? '');
		return text ? `\n/* front-matter style */\n${text}` : '';
	};
	const authorCss = deckPart(true);
	return {
		html: shown.html,
		hidden: shown.hidden,
		// Saved local-component CSS (extraCss) rides last so the deck's `.<name>`
		// slides export with their styles — same composition as the live preview.
		css: sheet + authorCss + (extraCss ? `\n/* studio-local-components */\n${withoutStampNonce(extraCss)}` : ''),
		mode,
		geom: { w: out.width || 1280, h: out.height || 720 },
		runtimeUrl: options.runtimeUrl,
		fontCss: previewFontFaceCss(),
		dagreUrl: options.dagreUrl,
		webOrigins: options.webOrigins ?? [],
		authorCss,
		...(out.flatCss !== undefined
			? { flatCss: unwrapFlatSheet(out.flatCss) + deckPart(false) + (extraCss ? `\n/* studio-local-components */\n${withoutStampNonce(extraCss)}` : '') }
			: {}),
	};
}

/**
 * Did every file this deck's render waits for arrive? Each loader lets the render go on without its file: math stays as
 * its source, an icon as its code, a code block without its colors. A render like that must not be kept.
 */
async function inputsArrived(options: SingleSlideOptions, source: string): Promise<boolean> {
	const faces = createThemeFetcher(options.themeBase).pluginFacesActive().split(',');
	return (
		pluginLibrariesReady(pluginLibrariesFor(source)) &&
		!pluginDataMissing(source) &&
		pluginsUsed(source, FACED_PLUGINS).every((p) => faces.includes(p)) &&
		!(await fenceGrammarsMissing(source))
	);
}

let live: { key: readonly unknown[]; render: Promise<DeckRender> } | null = null;

/**
 * The whole deck rendered for a surface that stays in this tab (`'scoped'`, `'live'`), kept until one of its inputs
 * changes. Present asks twice as it opens, for the Stage's document and for the narration, and again on every reopen;
 * each render is one long task on a long deck (engineering/decisions/2026-12-27-studio-open-freezes.md).
 * `extraCss` carries the Library's photo stamp, so a photo that changed under its name is a new key.
 */
export function liveDeckRender(options: SingleSlideOptions, source: string, palette: string, mode: 'light' | 'dark', extra?: ExtraTheme, extraCss?: string): Promise<DeckRender> {
	const key = [options, source, palette, mode, extra?.name, extra?.css, extraCss];
	if (live && key.every((v, i) => v === live?.key[i])) return live.render;
	const render = buildDeckRender(options, source, palette, mode, extra, extraCss, 'scoped', 'live', true);
	const mine = { key, render };
	live = mine;
	// Neither a failed render nor one drawn without a file that did not load is an answer to keep: the next ask tries again.
	const drop = () => { if (live === mine) live = null; };
	render.then(async () => { if (!(await inputsArrived(options, source))) drop(); }).catch(drop);
	return render;
}

/** `buildDeckRender`'s one on-demand module. Exported so a surface's idle warm-up
 *  (`warmArticleProjection`, `warmNarrationProjection`) fetches it with the rest of its path. */
export const loadDeckRenderFonts = () => import('@/playground/font-embed.js');
