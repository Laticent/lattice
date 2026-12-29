// Single canonical ambient declaration of the on-demand engine globals
// (`window.FeybonPlayground` — the marp render bridge — and
// `window.FeybonDeckPreview` — the filmstrip controller). Both are attached by
// the classic-script engine bundle (`feybon-playground.js`); callers guard their
// presence via `whenReady`/`ensureEngine` before use.
//
// WHY THIS FILE EXISTS: every lib module that touches these globals used to
// re-`declare global { interface Window … }` with its OWN local `PG` type — one
// said `unknown`, others said `{ render, addThemes, hasTheme }`, another the
// subset `{ addThemes, hasTheme }`. TypeScript merges those declarations and, on
// the conflicting member types, both reports TS2717 ("subsequent property
// declarations must have the same type") AND collapses `Window.FeybonPlayground`
// to `{}` — which then cascaded into every `.render`/`.addThemes`/`.hasTheme`
// "does not exist on type '{}'" error. Declaring the globals exactly once here,
// with the full shape, is the fix.

export interface FeybonPlaygroundEngine {
	render: (
		source: string,
		theme: string,
		/** `page` supplies the DECK POSITION of a partial-deck document ({ offset, total }),
		 *  so a single-slide render numbers itself truthfully without a whole-deck parse.
		 *  Omitted on every full-deck and export path, where numbering is already right. */
		opts?: { baseUrl?: string; samplesUrl?: string; assetUrls?: Record<string, string>; assetAlts?: Record<string, string>; stats?: boolean; page?: { offset: number; total?: number; deckSection?: { index: number; total: number; slides?: number } }; styles?: 'scoped' | 'flat'; pluginDefaults?: string[] },
	) => { html: string; css: string; flatCss?: string; width?: number; height?: number; stats?: import('@/lib/render-metrics').RenderStats; restyle?: () => string };
	/** Narrow the default plugin set every later render loads from; `null` restores every shipped
	 *  plugin (lib/playground/index.js). The Studio ships on the default set. */
	setPluginDefaults?: (names: string[] | null) => void;
	/** The plugins a WHOLE deck loads under the bundle's default set, or `null` on the shipped
	 *  default set. A slide rendered alone passes it as `pluginDefaults` (admission is deck-wide). */
	pluginAdmission?: (deck: string) => string[] | null;
	/** Moves whenever `setPluginDefaults` does — part of every render-cache key. */
	pluginDefaultsKey?: () => string;
	/** Register stylesheets. `{ name, css }` is the contract — identity is GIVEN, so the
	 *  store never regexes it back out of the sheet (and a directive-less sheet can no
	 *  longer register nothing while returning a `false` nobody checks). A bare string
	 *  stays valid for external consumers of this documented global, where the name is
	 *  recovered from `@theme`. See
	 *  engineering/decisions/2026-08-16-theme-identity-ownership.md. */
	addThemes: (themes: Array<{ name: string; css: string } | string>) => void;
	hasTheme: (name: string) => boolean;
	/** Can a theme with this CSS be composed from a packed base (lib/engine/themes.js)? One with broken CSS needs the base as written. */
	packsApart?: (css: string) => boolean;
	/** The packed base with pane twins, made from the plain one (lib/engine/css.js), for a page that can download nothing more. */
	addPaneTwins?: (packedCss: string) => string;
	/** Every link reference definition's target, used or not (lib/core/reference-targets.js). */
	referenceTargets?: (markdown: string) => string[];
	/** A plugin's service as the host hands it, or null when the plugin is off or offers none (lib/core/plugin-services.js). */
	pluginService?: (plugin: string, name: string) => ((...args: never[]) => unknown) | null;
	/** One typed span drawn by its plugin for a source editor's preview (lib/plugins/host.js `renderTyped`), or null. Markup: sanitize it. */
	renderTyped?: (token: string, content: string) => string | null;
	/** Fenced-code grammars this deck asks for that the bundle cannot color.
	 *  The bundle carries highlight.js core and Feybon's shell grammar only; every
	 *  other grammar is fetched per deck by docs/src/lib/ensure-hljs-language.ts. */
	missingLanguages?: (markdown: string) => string[];
	/** Register everything queued on `window.__feybonHljs`; returns what took. */
	drainLanguages?: () => string[];
	/** The chart layouts this deck's directives name whose kernel is not loaded (ESM engine only;
	 *  docs/src/lib/ensure-charts.ts loads them). Empty on the single-file engine. */
	chartsNeeded?: (markdown: string) => string[];
	/** Whether the deck writes a callout and this engine build has not got the half that draws it. */
	calloutsNeeded?: (markdown: string) => boolean;
	/** Whether the deck could hold a positional rule and the ESM engine has not loaded the rewrite (lib/core/positional-load.js). */
	positionalNeeded?: (markdown: string) => boolean;
	/** Whether a render needed the callout layer and had none, since the last call. Taking clears it. */
	takeMissingCallouts?: () => boolean;
	/** The chart layouts a render met with no kernel loaded, since the last call. */
	takeMissingCharts?: () => string[];
	/** Tokenize one fence body → each token's range in `code`. For a surface that
	 *  cannot take HTML — the Compose editor's ProseMirror `code_block`. Optional,
	 *  because an engine bundle older than this feature does not carry it. */
	highlightSpans?: (code: string, lang: string) => Array<{ from: number; to: number; cls: string }>;
	/** The structural auto-split the CLI export runs (lib/engine/structural-split.js), applied to a
	 *  `render()` result so a portrait/square deck paginates live the way its PDF does. A no-op
	 *  at landscape. `changed` counts the authored slides that split. Optional, because an engine
	 *  bundle older than this feature does not carry it. */
	/** The fit verdict's probes, selectors and tolerance (lib/playground/index.js), for the measured split. */
	fitVerdictConfig?: () => Record<string, unknown>;
	splitForPreview?: (html: string, source: string, width?: number, height?: number, opts?: { firstSlide?: number; settle?: boolean; plan?: Record<string, unknown> | 'whole' | null }) => { html: string; changed: number; applies?: boolean; planned?: string[]; pending?: boolean };
	/** A promise that resolves once `splitForPreview` can split a box this size, while the engine loads its splitter on
	 *  demand; undefined when nothing has to load (a box that never splits, 16:9, or a splitter already loaded), so a
	 *  caller awaits only a real load. Call it before `splitForPreview`, or a portrait or square render comes back
	 *  unsplit (`pending: true`). Optional, because an engine bundle older than this splits synchronously. */
	splitReady?: (width?: number, height?: number) => Promise<void> | undefined;
	/** Can a slide in this render give its key insight a page of its own (lib/engine/split-gate.js)? A host measures
	 *  when it can, even if the structural split cut nothing. Optional: an older engine bundle lacks it. */
	codaMayMove?: (html: string) => boolean;
	/** Author CSS the host appends after the theme, widened so its `section.<layout>` rules
	 *  reach a pane of the rendered `html` (lib/core/pane-css.js). Unchanged without a pane.
	 *  Optional, because an engine bundle older than this does not carry it. */
	widenPaneCss?: (css: string, html: string) => string;
	/** The deck's front-matter `style:` as the CLI export writes it (lib/export/author-css.js `exportGlobalCss`):
	 *  packed, positional rules rewritten, widened to the panes of `html`. '' without a `style:`. `scoped` packs it as
	 *  the scoped engine sheet is packed, for a frame that holds that sheet. The host appends it after the theme and
	 *  before its own saved CSS, through `sanitizeStyleText`. Optional for an older bundle. */
	deckStyleCss?: (markdown: string, html: string, opts?: { scoped?: boolean }) => string;
	languages?: {
		has: (name: string) => boolean;
		list: () => string[];
		needed: (markdown: string) => string[];
		missing: (markdown: string) => string[];
		spans?: (code: string, name: string) => Array<{ from: number; to: number; cls: string }>;
	};
}

/** The virtual filmstrip's window controls (deck-preview.js). Optional: a bundle from before
 *  the virtual list has none, and the host then runs fully mounted. */
type VirtualState = { lastSections: unknown } | null | undefined;
export interface FeybonDeckPreviewController {
	/** The frame's host markup and runtime tokens, for the on-demand style loader's scan (deck-preview.js). */
	scanShell?: import('./style-loader').ScanShell;
	attachVirtual?: (frame: HTMLIFrameElement, getState: () => VirtualState, onChange?: () => void) => void;
	mountAround?: (frame: HTMLIFrameElement, state: VirtualState, index: number) => boolean;
	syncVirtual?: (frame: HTMLIFrameElement, state: VirtualState) => boolean;
	/** The filmstrip's frame document (deck-preview.js), for the measured split's hidden measuring frame. */
	measureDoc?: (opts: Record<string, unknown>) => string;
	renderDeck: (
		opts: Record<string, unknown>,
	) => { state: { frameSig: string; lastSections: unknown }; count: number; patched: boolean; restyled?: boolean; anchor?: { index: number; frac: number; slide?: string } | null };
}

declare global {
	interface Window {
		FeybonPlayground?: FeybonPlaygroundEngine;
		FeybonDeckPreview?: FeybonDeckPreviewController;
		// Injected INSIDE the preview iframe by deck-preview.js's FIT agent: rescale
		// every slide to the iframe width and flip `.feybon` visible. A host reads
		// it off `iframe.contentWindow` to re-reveal a deck that was rendered while
		// its pane was `display:none` (0-width) — the FIT gate can't scale a 0-width
		// iframe, so the reveal has to be re-triggered once the pane is laid out.
		__feybonFit?: () => void;
		// Drag-time FIT suspension (pane-splitter): the parent suspends per-frame
		// re-fits while dragging the divider and resumes (one fit) on release.
		__feybonFitSuspend?: () => void;
		__feybonFitResume?: () => void;
		// A plugin's browser library (docs/src/lib/ensure-plugin-libraries.ts; the manifest's `assets.library`): the
		// host's stub baked into feybon-playground.js (lib/engine/katex-browser-stub.js) exposes the register call to
		// receive the real library once its script loads, and the script sets its flag here, the loader's poll target.
		__feybonRegisterKatex?: (katex: unknown) => void;
		__feybonLibraryReady?: Record<string, boolean>;
		// On-demand highlight.js grammars (docs/src/lib/ensure-hljs-language.ts +
		// tools/build-hljs-languages.js): each grammar file pushes
		// `[name, definition]` onto this queue, and lib/playground's
		// `drainLanguages()` registers them. A QUEUE rather than a callback so a
		// file that lands before the engine bundle finishes evaluating is not lost —
		// classic <script> arrival order is not something the page controls.
		__feybonHljs?: Array<[string, unknown]>;
	}
}
