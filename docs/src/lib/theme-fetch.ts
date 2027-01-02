// Shared theme fetch + registration (the "ensureThemes" pattern).
//
// WRAP, DON'T REINVENT — and DON'T COPY. The marp render path lives in
// window.FeybonPlayground (the on-demand engine bundle). Every docs surface
// that renders a live slide must first register the palette CSS the engine will
// theme with: fetch `themeBase + <name>.css`, hand the text to PG.addThemes,
// and avoid re-fetching/re-registering the same theme. That logic was copied
// verbatim across the landing bridge, the playground bridge, the specimen
// renderer, and both Workbench studios. This module is the single source.
//
// `createThemeFetcher(themeBase)` returns:
//   - fetch(name)            → Promise<cssText>, in-memory cached per name
//   - ensure(palette, mode)  → registers feybon + the palette (+ -dark in dark
//                              mode), each once; the exact single-slide pattern
//   - ensureBase()           → registers just the base once (the studios'
//                              ensureBaseTheme: they register their own derived
//                              palettes, so they only need the base contract)
//   - ensurePluginFaces(p)   → registers the base again with those plugins' fonts
//   - prefetchLive(…)        → downloads what `ensure` will register, before the
//                              engine is there to register it in
//   - has(name)              → PG.hasTheme(name)
// With `{ live: true }` (the single-slide preview) the base is the packed one, and
// `panes` picks the copy for a deck that may hold panes.
//
// Touches window/fetch, so it lives outside the React tree. Callers that render
// must guarantee window.FeybonPlayground exists first (whenReady / load-engine).

// `window.FeybonPlayground` is declared once, canonically, in playground-global.d.ts.

import packedBase from '../../../lib/engine/packed-base.js';
// THE theme graph, declared in the manifests and baked into the catalog — not
// re-derived by regexing `@import` out of the fetched CSS. That scan lived here as
// `themeImportNames` and was the third such resolver in the repo; the three had
// already drifted (the emulator's missed a minified `@import"onyx"` that this one
// handled). See engineering/decisions/2026-08-16-manifest-is-the-theme-contract.md.
import { themeChain } from '../../../lib/palette/chain.mjs';
import { THEME_EDGES } from '../../../lib/palette/edges.generated.mjs';
import type { StyleLoader } from './style-loader';
import { materializeThemeFontUrls, PREPARED_SHEETS, rewriteThemeFontUrls, stripPluginFaces } from './theme-font-urls.mjs';

const { PACKED_BASE, PACKED_PANE_BASE } = packedBase;

// Module-level shared cache keyed by themeBase — so EVERY preview host that renders against
// the same theme root shares ONE fetch + ONE decoded/rewritten ~560KB CSS string, instead of
// each host allocating + retaining its own copy (the per-host theme-fetch leak / peak-memory
// cost, audit 2026-07-20-studio-degradation-audit). The CSS for a given (themeBase, name) is
// identical across hosts, so sharing is safe; the engine-side registry (PG.addThemes/hasTheme)
// was already globally deduped — this closes the docs-side duplication the audit measured.
// `baseMode` says WHICH `feybon` the engine holds, because the engine has exactly one slot for it and
// every consumer on the page renders against whatever is there. 'full' is the whole sheet; 'subset' is
// the on-demand modules a style loader gathered (style-loader.ts), which is correct only for the
// documents that loader scanned. A consumer with no loader (an export, a chat figure) demands 'full',
// and 'full' is never replaced by a subset again, so a subset can never be what a stranger renders with.
// A `live` fetcher (the single-slide preview) does not use that slot: it registers the packed base under names of its own
// (lib/engine/packed-base.js), which only a live render reads. `facesIn` is the plugin faces each registered base carries, and
// `writtenMissing` says that a saved theme with broken CSS is drawn without the whole base, until it can be had.
type FetcherState = { fetched: Record<string, Promise<string>>; registering: Record<string, Promise<void>>; baseMode: 'none' | 'subset' | 'full'; baseVersion: number; subsetReady: Promise<void> | null; facesWanted: string[]; facesIn: Record<string, string>; writtenMissing: boolean };
const sharedState = new Map<string, FetcherState>();
function stateFor(themeBase: string): FetcherState {
	let s = sharedState.get(themeBase);
	if (!s) {
		s = { fetched: {}, registering: {}, baseMode: 'none', baseVersion: 0, subsetReady: null, facesWanted: [], facesIn: {}, writtenMissing: false };
		sharedState.set(themeBase, s);
	}
	return s;
}
/** Test-only: clear the module-level shared cache so each case starts isolated (the shared
 *  cache is the production contract; tests reset it in beforeEach). Not for runtime use. */
export function __resetThemeFetcherCache(): void {
	sharedState.clear();
}

export function createThemeFetcher(themeBase: string, opts: { styles?: StyleLoader; live?: boolean } = {}) {
	const state = stateFor(themeBase);
	const styles = opts.styles;
	const fetched = state.fetched; // theme name → Promise<cssText>, SHARED across hosts of this themeBase

	/** Fetch `<themeBase><name>.css` once; cache the Promise per name. `started` is a fetch of the prepared file the page already has under way (null: it failed). */
	function fetchTheme(name: string, started?: Promise<string | null>): Promise<string> {
		if (!fetched[name]) {
			const read = (file: string) =>
				fetch(themeBase + file).then((r) => {
					if (!r.ok) throw Object.assign(new Error('theme ' + name + ' (' + r.status + ')'), { status: r.status });
					return r.text();
				});
			const original = () => read(name + '.css').then((css) => rewriteThemeFontUrls(css, themeBase));
			// The base comes build-prepared (theme-font-urls.mjs): the same bytes the rewrite below
			// produces, for a string replace instead of a tokenizer pass over ~560 KB. A host that did not
			// stage the prepared copy, or a copy that fails to load, falls back to the original. A packed base
			// has no original: its caller falls back to the whole one (`ensureLiveBase`).
			const prepared = PREPARED_SHEETS[name] && (started ?? Promise.resolve(null)).then((css) => css ?? read(PREPARED_SHEETS[name].file)).then((css) => materializeThemeFontUrls(css, themeBase));
			fetched[name] = (prepared ? (PREPARED_SHEETS[name].packed ? prepared : prepared.catch(original)) : original())
				// The cache is now SHARED across hosts (module-level), so a rejected promise would
				// poison EVERY host on a TRANSIENT failure — drop the entry so the next host retries.
				// But a 404 is a DESIGNED negative result (many palettes ship no `-dark` companion;
				// `ensure(dark)` fetches it with a swallowing `.catch`), so keep it negatively cached —
				// else we'd re-fetch the 404 on every render (red-team finding on Fix A).
				.catch((e) => {
					if (e?.status !== 404) delete fetched[name];
					throw e;
				});
		}
		return fetched[name];
	}

	// feybon.css bakes in a plugin's OWN `@font-face` rules unconditionally (the math plugin's typesetter: 20 of them), and
	// the engine force-loads EVERY declared face at runtime boot (lib/core/font-settle.js — a first overflow measurement
	// must not be taken against fallback metrics). Net effect: ~254KB of math woff2 downloaded into the preview frame of a
	// deck with no math in it (2026-08-17 loading audit §3, §9.6). They are stripped at REGISTRATION and put back by
	// `ensurePluginFaces()` the moment a source uses the plugin — callers await that before the render, so the first slide
	// that uses it already has them and there is no fallback-font flash. Stripping here and not in `dist/feybon.css` is
	// deliberate: that file is a PUBLISHED export artifact (package.json `files`, consumed by the runtime, the engine and
	// the PDF path) whose self-hosted faces are what make math render with zero network. Editing it would change exported
	// bytes and trip the export sign-off gate; this seam is docs-only. Which rules belong to which plugin is the plugin's
	// declared font directory (theme-font-urls.mjs), so this file names none.
	function withFaces(css: string): string {
		return stripPluginFaces(css, state.facesWanted);
	}

	/**
	 * Put back the faces of `plugins` (a deck's plugins with fonts, `FACED_PLUGINS` asked through plugin-use.ts). Idempotent;
	 * call (and await) before rendering a source that uses them. Once wanted, every later registration of any base keeps them.
	 */
	function ensurePluginFaces(plugins: readonly string[], panes = false): Promise<void> {
		if (!plugins.length) return Promise.resolve();
		// Grown BEFORE the fetch resolves: any registration racing this one has to carry the faces too.
		state.facesWanted = [...new Set([...state.facesWanted, ...plugins])].sort();
		return opts.live ? ensureLiveBase(panes) : ensureFullBase();
	}

	/**
	 * The plugins whose faces are in the registered base, as one signature string ('' for none). Preview hosts fold
	 * this into their patch signature: the faces live in the COMPOSED stylesheet, and the cheap body-patch path
	 * deliberately does not rewrite that <style> — so without a signature change the first render that uses the plugin
	 * after registration would patch its output over a stylesheet that still has no faces, and it would paint in fallback
	 * metrics. Measured exactly that way before this was threaded through. It says what is REGISTERED, not what is wanted, for
	 * the same reason: a frame stamped before the faces landed was composed without them.
	 */
	function pluginFacesActive(panes = false): string {
		const faces = (opts.live ? state.facesIn[packedName(panes)] : undefined) ?? state.facesIn.feybon ?? '';
		return faces + (state.writtenMissing ? '!' : '');
	}

	/** True once the engine reports the named theme is registered. */
	function has(name: string): boolean {
		return Boolean(window.FeybonPlayground?.hasTheme(name));
	}

	/** Does the engine hold base `name` with the faces now wanted? */
	const holds = (PG: NonNullable<Window['FeybonPlayground']>, name: string) => PG.hasTheme(name) && state.facesIn[name] === state.facesWanted.join(',');

	/** Register `css`, a base, under `name`, with the faces now wanted. */
	function addBase(PG: NonNullable<Window['FeybonPlayground']>, name: string, css: string): void {
		PG.addThemes([{ name, css: withFaces(css) }]);
		state.facesIn[name] = state.facesWanted.join(',');
	}

	/** Register `css` as THE base and count it: a render that began under an earlier base is stale (see `growBase`). */
	function setBase(PG: NonNullable<Window['FeybonPlayground']>, css: string, mode: 'subset' | 'full'): void {
		addBase(PG, 'feybon', css);
		state.baseMode = mode;
		state.baseVersion++;
	}

	/**
	 * Register the WHOLE base `feybon.css`. The fetch is memoized (a 404 included), and what the engine holds is asked on every
	 * call: a subset registered since, faces wanted since, or an engine that dropped the base all register it again.
	 */
	function ensureFullBase(): Promise<void> {
		const PG = window.FeybonPlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		return fetchTheme('feybon').then((css) => {
			if (state.baseMode !== 'full' || !holds(PG, 'feybon')) setBase(PG, css, 'full');
		});
	}

	/**
	 * The whole base beside a live fetcher's packed one, for a saved theme with broken CSS. Nothing waits for it: the packed one
	 * draws the slide, so a request that fails or never answers cannot hold it, and `landed` runs when the whole one is in.
	 */
	function ensureWrittenBase(landed: () => void): void {
		const PG = window.FeybonPlayground;
		state.writtenMissing = !(PG && state.baseMode === 'full' && holds(PG, 'feybon'));
		if (!state.writtenMissing) return;
		void ensureFullBase().then(
			() => {
				state.writtenMissing = false;
				landed();
			},
			() => {},
		);
	}

	const packedName = (panes: boolean) => (panes ? PACKED_PANE_BASE : PACKED_BASE);

	/** Is the pane base made from the plain one? Yes once this page asked for the plain one, unless it has the shipped file already. */
	const madeFromPlain = (panes: boolean) => panes && PACKED_BASE in fetched && !(PACKED_PANE_BASE in fetched);

	/**
	 * Register the packed base a live render composes from. A page that holds the plain one makes the pane one from it, rule for
	 * rule (css.js `addPaneTwins`): no download, so a first pane never waits for the network and draws offline, or after a deploy
	 * took this tab's folder away. If neither can be had, the whole base: the engine packs that itself.
	 */
	function ensureLiveBase(panes: boolean): Promise<void> {
		const PG = window.FeybonPlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		const name = packedName(panes);
		if (holds(PG, name)) return Promise.resolve();
		const register = (css: string) => {
			if (!holds(PG, name)) addBase(PG, name, css);
		};
		const twins = PG.addPaneTwins;
		// Asked before the work, not only before the registration: calls that wait together make it once.
		const fromPlain = () => (panes && twins ? fetched[PACKED_BASE]?.then((plain) => (holds(PG, name) ? undefined : register(twins(plain)))) : undefined);
		const load = () => fetchTheme(name).then(register, () => (fromPlain() ?? Promise.reject()).catch(ensureFullBase));
		const plain = fromPlain();
		if (!plain) return load();
		// Both asked for: the first to arrive serves, so neither can hold the slide up by never answering.
		return (name in fetched ? Promise.any([fetchTheme(name).then(register), plain]) : plain).catch(load);
	}

	/** Register the plain packed base beside the pane one that is drawing a deck without panes (live-panes.ts). Nothing waits on
	 *  it, and a failure changes nothing: the pane base goes on drawing. */
	function addPlainBase(): Promise<void> {
		return fetchTheme(PACKED_BASE).then(
			(css) => {
				const PG = window.FeybonPlayground;
				if (PG && !holds(PG, PACKED_BASE)) addBase(PG, PACKED_BASE, css);
			},
			() => {},
		);
	}

	/** The loader's floor (index + always-needed modules), registered as the base. Never over a full base. */
	function ensureSubsetBase(): Promise<void> {
		const PG = window.FeybonPlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		if (!styles) return ensureFullBase();
		if (!state.subsetReady) {
			state.subsetReady = styles.ready().catch((e) => { state.subsetReady = null; throw e; });
		}
		return state.subsetReady.then(() => {
			// Decided synchronously with the write: a full base that landed while the floor was
			// fetching must win, and a base the engine dropped is registered again.
			if (state.baseMode === 'full' && PG.hasTheme('feybon')) return;
			if (state.baseMode === 'subset' && PG.hasTheme('feybon')) return;
			setBase(PG, rewriteThemeFontUrls(styles.css(), themeBase), 'subset');
		});
	}

	/** Register the base contract: the packed base for a live fetcher (`panes`: the one for a deck that may hold panes), the
	 *  loader's subset when this fetcher has one, else the whole sheet. */
	function ensureBase(panes = false): Promise<void> {
		if (opts.live) return ensureLiveBase(panes);
		if (!styles) return ensureFullBase();
		// The loader failing (index 404, a module fetch error) must cost bytes, never the render.
		return ensureSubsetBase().catch(() => ensureFullBase());
	}

	/**
	 * Scan the slides the engine rendered and bring in the style modules they need. Resolves true when
	 * the registered base changed, so the caller must take a fresh sheet (the engine's `restyle()`). False
	 * when the base is the whole sheet already (another consumer demanded it), or nothing new is needed.
	 */
	async function growBase(html: string, renderedUnder: number = state.baseVersion, sheetText = ''): Promise<boolean> {
		const PG = window.FeybonPlayground;
		if (!styles || !PG) return false;
		// A base registered since the render began (a stranger's whole sheet, another render's modules)
		// means the sheet that render holds is stale even when this scan finds nothing new.
		const stale = () => state.baseVersion !== renderedUnder;
		if (state.baseMode === 'full' && PG.hasTheme('feybon')) return stale();
		let verdict: 'same' | 'grew' | 'whole';
		try {
			verdict = await styles.ensureFor(html, sheetText);
		} catch {
			// Cannot say what the slides need: the whole sheet is the only safe answer. If it cannot be
			// had either (offline, or a tab that outlived a deploy and its hashed folder), keep drawing
			// with what is loaded: a sheet short of one module beats an error on every edit.
			return wholeSheet();
		}
		if (verdict === 'whole') {
			// The slides use most of the sheet: one file beats a hundred modules.
			return wholeSheet();
		}
		if (verdict === 'same' && !stale()) return false;
		// A whole sheet landed while the modules were fetching: the render is stale, the base is right.
		if (state.baseMode === 'full') return true;
		// Re-register what is loaded NOW, so the sheet this render gets back includes every module a
		// concurrent render fetched, registered or not yet.
		setBase(PG, rewriteThemeFontUrls(styles.css(), themeBase), 'subset');
		return true;
	}

	/** Load the whole sheet as the base. True when it is now the base; false (never a throw) when it cannot be fetched. */
	function wholeSheet(): Promise<boolean> {
		return ensureFullBase().then(
			() => true,
			() => false,
		);
	}

	/**
	 * Fetch the whole sheet once the page is quiet and make it the base. The loader's win is the FIRST
	 * paint; this is the net under it: a module the scan could not know to ask for (a class script adds
	 * later) heals within seconds, and a tab that outlives a deploy has the sheet in memory before its
	 * hashed folder is gone. Never throws; resolves true when the whole sheet is the base.
	 */
	function backstop(): Promise<boolean> {
		if (!styles) return Promise.resolve(false);
		return state.baseMode === 'full' ? Promise.resolve(true) : wholeSheet();
	}

	/** The count of base registrations so far; a render reads it before it starts and hands it to `growBase`. */
	function baseVersion(): number {
		return state.baseVersion;
	}

	/** Changes whenever the registered base does: fold it into a host's render signature. */
	function baseSignature(): string {
		if (!styles) return ''; // a fetcher with no loader changes nothing about its host's signature
		return state.baseMode === 'subset' ? 's' + styles.signature() : state.baseMode === 'full' ? 'f' : '';
	}

	/**
	 * Register feybon + the requested palette (+ its `-dark` companion when in
	 * dark mode), each fetched/registered at most once. Mirrors the inline
	 * ensureThemes every single-slide host used.
	 */
	// Register a theme AND the transitive theme-name `@import` closure it needs.
	// The engine's resolveThemeImports only inlines an import whose target is
	// already registered, so a multi-level chain (e.g. a11y-deuteranopia →
	// a11y-base → onyx → feybon) renders STRIPPED unless every link is present.
	// Follows bare `@import 'name'` directives (url() font imports are ignored);
	// `feybon` is `ensure`'s. Each name registered at most once.
	const registering = state.registering;
	function register(name: string): Promise<void> {
		const PG = window.FeybonPlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		if (name === 'feybon') return Promise.resolve(); // the base is `ensure`'s own job
		if (!registering[name]) {
			registering[name] = fetchTheme(name)
				.then((css) => {
					if (!PG.hasTheme(name)) PG.addThemes([{ name, css }]);
					// The engine inlines a theme-name `@import` only if its target is already
					// registered, so a multi-level chain (a11y-deuteranopia → a11y-base → onyx
					// → feybon) renders STRIPPED unless every link is present. The chain is
					// DECLARED (manifest `extends`, baked into THEME_EDGES) rather than
					// re-derived from the fetched CSS. A name absent from the catalog has no
					// declared parent, so its chain is itself — correct, and the only answer
					// available without parsing.
					const deps = themeChain(name, THEME_EDGES).filter((d: string) => d && d !== name);
					return Promise.all(deps.map(register)).then(() => undefined);
				})
				.catch((e) => { if (e?.status !== 404) delete registering[name]; throw e; }); // self-heal transient only; keep a 404 (absent `-dark`) negatively cached
		}
		// Eviction-safe (same rationale as ensureBase): re-add the direct theme if a future
		// engine eviction dropped it after the shared memo resolved. (Deps re-register on the
		// first call only; a fuller re-walk waits until fix D actually adds eviction.)
		return registering[name].then(() => {
			if (!PG.hasTheme(name)) return fetchTheme(name).then((css) => { PG.addThemes([{ name, css }]); });
		});
	}

	function ensure(palette: string, mode: 'light' | 'dark', panes = false): Promise<void> {
		const PG = window.FeybonPlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		// The base is asked for on EVERY call, not only inside the palette's first registration: a
		// palette another fetcher registered earlier resolves from the memo, and without this a
		// consumer with no loader would render against the subset that fetcher left in the engine.
		const jobs: Promise<void>[] = [register(palette), ensureBase(panes)];
		if (mode === 'dark') jobs.push(register(palette + '-dark').catch(() => {}));
		return Promise.all(jobs).then(() => undefined);
	}

	/** Start the fetches a live `ensure` will wait on, without the engine; `base` is the packed base's when the page started it already.
	 *  A failure is the render's to report. */
	function prefetchLive(palette: string, mode: 'light' | 'dark', panes = false, base?: Promise<string | null>): void {
		if (!madeFromPlain(panes)) void fetchTheme(packedName(panes), base).catch(() => {});
		for (const name of [palette, ...(mode === 'dark' ? [`${palette}-dark`] : [])]) void fetchTheme(name).catch(() => {});
	}

	return { fetch: fetchTheme, prefetchLive, ensure, ensureBase, addPlainBase, ensureWrittenBase, prefetchFloor: styles ? () => styles.ready() : undefined, growBase, backstop, baseVersion, baseSignature, ensurePluginFaces, pluginFacesActive, has };
}

export type ThemeFetcher = ReturnType<typeof createThemeFetcher>;
