// The SINGLE choke point every docs-site surface calls the engine's render()
// through — so an engine-loading gate is ONE edit, not N.
//
// WHY THIS EXISTS. Every docs render surface (single-slide-render.ts,
// playground-engine.ts, the Studio's Foundry faculties, share-export.ts
// — the Workbench studios and the Studio's Share/export pipeline) used to call
// `window.FeybonPlayground.render(...)` directly. That stopped being enough
// once KaTeX needed to load lazily (~78.5KB gz, was 13.5% of the engine bundle
// unconditionally, even for decks with zero math — see engineering/decisions/
// 2026-07-10-landing-perf-katex-defer.md §4): deferring it means gating the
// call with an `await` — load the KaTeX provider FIRST, then call the still-
// synchronous render(). With 7 independent call sites, that gate would need
// to be added — and kept correct — in 7 places forever after. This module
// exists so it's added in ONE: tools/build-playground.js aliases math.js's
// `katex` import to lib/engine/katex-browser-stub.js, so feybon-playground.js
// no longer bundles KaTeX at all — a separate on-demand bundle
// (lib/plugins/math/shared/katex-provider.js → feybon-katex.js) carries it instead,
// loaded here only when a pre-scan (lib/plugins/math/math.syntax.mjs's
// sourceHasMath, KaTeX-free by construction) finds math syntax in the source.
//
// (The Drawing Board used to carry an un-migrated `PG.render()` call site here,
// exempted while that surface was frozen; it retired with the route in the Studio
// succession — engineering/decisions/2026-07-03-studio-succession.md P5 — so the
// exemption is moot and every remaining call site goes through this module.)

import { appendAutoGlossary } from '../../../lib/core/glossary-auto.mjs';
import { DRAW_WARM } from '../../../lib/plugins/draw-warm.generated.mjs';
import { renderWithCodePackages } from './code-packages/entry';
import { ensureCalloutLayer, ensureCharts, ensurePositional } from './ensure-charts';
import { ensureFenceLanguages } from './ensure-hljs-language';
import { ensurePluginData } from './ensure-plugin-data';
import { ensurePluginLibraries } from './ensure-plugin-libraries';
import type { FeybonPlaygroundEngine } from './playground-global';
import { warmPreviewDrawHost } from './preview-draw-host';


export type RenderMarkdownOpts = {
	baseUrl?: string;
	/** Where `sample:<name>` images resolve — the staged lib/samples/ (./samples-base.ts). */
	samplesUrl?: string;
	/** Where `asset:<name>` Library photos resolve: name → URL (a `blob:` object URL in the Studio).
	 *  Left unset, the Studio's render-options hook fills it when the source names an `asset:`
	 *  reference (components/studio/asset-render-hook.ts); every other surface passes nothing. */
	assetUrls?: Record<string, string>;
	/** `asset:<name>` → the photo's description. The engine fills an EMPTY alt from it; an alt the author wrote
	 *  stays. Filled by the same hook as `assetUrls`, and by an export beside its data-URI map. */
	assetAlts?: Record<string, string>;
	/** A picture's pixel size before it loads, `{ w, h }` or null: `url` is what the reference resolved to, `ref` what the author
	 *  wrote (`asset:<name>`). The Studio's hook fills it from the Library; the engine knows `sample:` sizes itself. */
	imageSize?: (url: string, ref?: string) => { w: number; h: number } | null;
	stats?: boolean;
	/** `false` for a render nobody will see, such as a scan of the HTML: it does not warm the previews' draw
	 *  host, so a scan cannot reopen a draw frame the preview closed (a frame whose modules failed to load). */
	warmDraw?: boolean;
	/** Caller-supplied DECK POSITION for a document holding only part of the deck:
	 *  `offset` slides precede it, the deck holds `total`. Lets a preview render the
	 *  shown slide ALONE and still print a true page number, instead of re-parsing the
	 *  whole deck to recompute a position the caller already knows. */
	page?: {
		offset: number;
		total?: number;
		/** Which divider-delimited section the slide sits in, and how many the deck has —
		 *  what the progress rail and watermark glyph would otherwise recount by walking
		 *  every section of the whole deck. */
		deckSection?: { index: number; total: number; slides?: number };
	};
	/** The style-delivery mode (engineering/decisions/2026-09-24-one-style-delivery-spine.md
	 *  §4). `'flat'` also returns `flatCss`, for a host that shows slide content outside any
	 *  slide (Read · Article); `css` keeps the scoped preview shape either way. */
	styles?: 'scoped' | 'flat';
	/** This is the preview's own render: the code-package notice hears which packages failed in
	 *  it (code-packages/door.ts). A scan, a gate or an export rendering on the side leaves it unset. */
	codeStatus?: boolean;
	/** The extra CSS this render will paint with. When it carries the code-package stamp, the door draws a package
	 *  or a plugin as approved only if that stamp says so, so the markup and the plugin's sheet match
	 *  (code-packages/door.ts `approvalsInStamp`, #3292). Unset: the live approvals. */
	codeApproval?: string;
	/** The default plugin set for THIS render (engine `render(…, { pluginDefaults })`). A slide
	 *  rendered alone passes the whole deck's admission (`PG.pluginAdmission`): it is deck-wide. */
	pluginDefaults?: string[];
	/** Compose the pane sheet for EVERY pane layout, not only those on this slide, so it is the same
	 *  for all of a deck's slides (lib/core/pane-css.js `stablePaneScope`). Set by the single-slide frame
	 *  only; an export leaves it unset and keeps the exact-classes sheet. */
	stablePaneSheet?: boolean;
	/** Leave `css` empty: the caller composes it with the result's `restyle()`, in a task of its own, so a whole deck's
	 *  slides and its sheet are not one freeze. */
	lateSheet?: boolean;
	/** The build-precomposed default preview sheet (theme-font-urls.mjs `PREPARED_PREVIEW_FILE`): the
	 *  engine uses it in place of composing one, and only for a preview render of the default `cuoio`
	 *  HD deck with no panes while neither `feybon` nor `cuoio` is registered (lib/engine/index.js). */
	preparedPreviewCss?: { css: string };
	/** Will this render be split by measurement (lib/engine/index.js `activeMeasured`)? Unset: the deck's `fit:` decides.
	 *  `false` for a surface that shows a slide unsplit (the Studio's Present and slide overview), so a chart on a phone
	 *  page keeps the room its key insight takes there instead of being drawn for a page the insight has left. */
	measured?: boolean;
};
/**
 * A host's chance to add options to a render, given the source about to be rendered. The Studio
 * registers one (components/studio/asset-render-hook.ts) to hand the engine its Library-photo map.
 * It lives behind a hook, not in this file, because this module is on the home page's and the
 * Playground's startup path and neither has a Library: the code for it ships only to the Studio.
 */
export type RenderOptsHook = (source: string, opts: RenderMarkdownOpts | undefined) => Promise<RenderMarkdownOpts | undefined>;
let optsHook: RenderOptsHook | null = null;
export function setRenderOptsHook(hook: RenderOptsHook | null): void {
	optsHook = hook;
}
export type RenderMarkdownResult = {
	html: string;
	css: string;
	flatCss?: string;
	width?: number;
	height?: number;
	stats?: import('@/lib/render-metrics').RenderStats;
	/** The sheet for THIS deck against the themes registered now (a non-enumerable property of the engine's result, so a spread or a clone drops it). */
	restyle?: () => string;
};

/**
 * Render `source` through the engine. `PG` is passed explicitly (never read
 * off `window` here) so each call site keeps its own "is the engine loaded
 * yet" gating (a `whenReady` poll, `ensureReady()`, a direct `window` check —
 * they genuinely differ) rather than this module reimplementing three
 * different readiness patterns.
 *
 * Best-effort KaTeX preload: a failed/slow provider load never blocks or
 * fails the deck render — it just means that render's math falls through
 * math.js's own existing fallback (escaped source text) for THIS pass, the
 * same graceful-degradation contract math.js already promises for a
 * malformed formula. A later render (retry, edit) tries again.
 *
 * Fenced-code grammars ride the same contract, and land here for the same reason
 * KaTeX does: `PG.render` is synchronous BY DESIGN (lib/engine/README.md), so
 * anything that must be fetched before a render has to be awaited above it — and
 * this is the one chokepoint every docs render surface passes through. The engine
 * bundle carries highlight.js core and Feybon's shell grammar only
 * (engineering/decisions/2026-10-15-code-plugin.md), so `ensureFenceLanguages` fetches
 * the grammars this deck names, and the ones those embed — median 2.1 KB each — and
 * never rejects: a grammar that will not load costs its fence its color, not its text.
 */
/**
 * What says a deck holds a figure a sandboxed draw frame draws, per kind: the pattern the registry build writes from each such plugin's
 * declared fences and aliases (lib/plugins/draw-warm.generated.mjs). A superset probe, like the other source probes: a deck that merely
 * quotes a fence at the start of a line gets a warm frame it never uses. This file names no plugin.
 */
const DRAW_WARM_PATTERNS = Object.entries(DRAW_WARM).map(([kind, source]) => [kind, new RegExp(source, 'm')] as const);

export async function renderMarkdown(
	PG: FeybonPlaygroundEngine,
	source: string,
	theme: string,
	opts?: RenderMarkdownOpts,
): Promise<RenderMarkdownResult> {
	// Auto-glossary (#920): the SAME source transform the CLI/export runs, applied at the one
	// chokepoint every docs render surface passes through — so a `glossary: auto` deck grows its
	// reference-appendix slide live in the Studio exactly as it does in the export (HARD RULE #1).
	// A no-op unless the deck opts in and defines terms; idempotent (strips its own trigger).
	const rendered = appendAutoGlossary(source);
	// A deck with a plot or a diagram warms the previews' draw host NOW, before the render and before the preview frame boots, so the
	// host's code, the library and the frame's start overlap them instead of following the first draw
	// (docs/src/lib/preview-draw-host-impl.ts; measured: they were 400 ms of a 520 ms first draw).
	if (opts?.warmDraw !== false) for (const [kind, pattern] of DRAW_WARM_PATTERNS) if (pattern.test(rendered)) warmPreviewDrawHost(kind);
	// A plugin's BROWSER LIBRARY (the math plugin's typesetter), split out of the engine bundle, loads here for a deck that
	// uses the plugin, before the synchronous render (ensure-plugin-libraries.ts; best-effort, and names no plugin).
	await ensurePluginLibraries(rendered);
	// Returns before touching the network for a deck with no code, or whose grammars
	// arrived on an earlier render: `missingLanguages` is then empty. It is not allocation-free
	// once a deck HAS a fence — `scanFences` splits the source and builds a Set — but
	// a fence-less deck short-circuits on an `indexOf` before allocating anything.
	await ensureFenceLanguages(rendered).catch(() => []);
	// A plugin's DATA (the icons plugin's drawings) is split out of the engine bundle the way KaTeX
	// is, so a deck that writes an icon fetches it here, once, before it renders (ensure-plugin-data.ts).
	await ensurePluginData(rendered);
	// CHART KERNELS (ensure-charts.ts): the ESM engine carries none, so the ones this deck's directives
	// name load here, before the synchronous render. The single-file engine answers none needed.
	// A load that fails REJECTS (a ChunkLoadError): a chart drawn as its source list would be wrong.
	await ensureCharts(PG.chartsNeeded?.(rendered) ?? []);
	// The callout layer's lane and markers (ensure-charts.ts): a deck that writes `@callout` loads them here.
	await ensureCalloutLayer(PG.calloutsNeeded?.(rendered) ?? false);
	// The positional rewrite (ensure-charts.ts): a deck whose CSS picks a slide by its place loads it here.
	await ensurePositional(PG.positionalNeeded?.(rendered) ?? false);
	// CODE PACKAGES (contract note §9): with none saved this is exactly `PG.render`; with some, the
	// render runs twice around the registry's code-packages slot, and each package runs sandboxed
	// after the user approved it (code-packages/door.ts). One chokepoint, so every Studio surface
	// and every export runs them the same way.
	// A host's added options (the Studio's Library-photo map). A deck that needs none gets `opts`
	// back untouched. A hook that throws must never fail a render, so it falls back to `opts`.
	let withHook = opts;
	if (optsHook) {
		try {
			withHook = await optsHook(rendered, opts);
		} catch {
			withHook = opts;
		}
	}
	// A callout the scan above did not see (one written through markup) makes the chart throw a ChunkLoadError and
	// records the miss: load the layer and render once more, as for a chart kernel below. Anything else rethrows.
	const draw = async () => {
		try {
			return await renderWithCodePackages<RenderMarkdownResult>(PG, rendered, theme, withHook);
		} catch (e) {
			if (!PG.takeMissingCallouts?.()) throw e;
			await ensureCalloutLayer(true);
			return renderWithCodePackages<RenderMarkdownResult>(PG, rendered, theme, withHook);
		}
	};
	const out = await draw();
	// The scan reads directive comments, and over every tracked deck it has never missed a chart the
	// render drew. Should one ever slip past it, the dispatch recorded it: load it and render once more.
	// The record is engine-wide, so a miss from a concurrent render can land here too; that costs one
	// extra render, never a wrong one, which is why nothing clears the record before rendering.
	const missed = PG.takeMissingCharts?.() ?? [];
	if (!missed.length) return out;
	await ensureCharts(missed);
	return draw();
}
