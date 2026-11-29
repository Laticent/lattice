// Shared theme fetch + registration (the "ensureThemes" pattern).
//
// WRAP, DON'T REINVENT — and DON'T COPY. The marp render path lives in
// window.LatticePlayground (the on-demand engine bundle). Every docs surface
// that renders a live slide must first register the palette CSS the engine will
// theme with: fetch `themeBase + <name>.css`, hand the text to PG.addThemes,
// and avoid re-fetching/re-registering the same theme. That logic was copied
// verbatim across the landing bridge, the playground bridge, the specimen
// renderer, and both Workbench studios. This module is the single source.
//
// `createThemeFetcher(themeBase)` returns:
//   - fetch(name)            → Promise<cssText>, in-memory cached per name
//   - ensure(palette, mode)  → registers lattice + the palette (+ -dark in dark
//                              mode), each once; the exact single-slide pattern
//   - ensureBase()           → registers just lattice.css once (the studios'
//                              ensureBaseTheme: they register their own derived
//                              palettes, so they only need the base contract)
//   - has(name)              → PG.hasTheme(name)
//
// Touches window/fetch, so it lives outside the React tree. Callers that render
// must guarantee window.LatticePlayground exists first (whenReady / load-engine).

// `window.LatticePlayground` is declared once, canonically, in playground-global.d.ts.

import { themeChain } from '../../../lib/theme/chain.mjs';
import { THEME_EDGES } from '../../../lib/theme/edges.generated.mjs';
import type { StyleLoader } from './style-loader';
// THE theme graph, declared in the manifests and baked into the catalog — not
// re-derived by regexing `@import` out of the fetched CSS. That scan lived here as
// `themeImportNames` and was the third such resolver in the repo; the three had
// already drifted (the emulator's missed a minified `@import"onyx"` that this one
// handled). See engineering/decisions/2026-08-16-manifest-is-the-theme-contract.md.
import { materializeThemeFontUrls, PREPARED_PREVIEW_FILE, PREPARED_THEME_FILE, rewriteThemeFontUrls, stripKatexFaces } from './theme-font-urls.mjs';

declare global {
	interface Window {
		__studioPrecomputedThemeExperiment?: boolean;
		__studioPrecomposedPreviewExperiment?: boolean;
		__studioPrimaryPreviewCssExperiment?: boolean;
	}
}

// Module-level shared cache keyed by themeBase — so EVERY preview host that renders against
// the same theme root shares ONE fetch + ONE decoded/rewritten ~560KB CSS string, instead of
// each host allocating + retaining its own copy (the per-host theme-fetch leak / peak-memory
// cost, audit 2026-07-20-studio-degradation-audit). The CSS for a given (themeBase, name) is
// identical across hosts, so sharing is safe; the engine-side registry (PG.addThemes/hasTheme)
// was already globally deduped — this closes the docs-side duplication the audit measured.
// `baseMode` says WHICH `lattice` the engine holds, because the engine has exactly one slot for it and
// every consumer on the page renders against whatever is there. 'full' is the whole sheet; 'subset' is
// the on-demand modules a style loader gathered (style-loader.ts), which is correct only for the
// documents that loader scanned. A consumer with no loader (an export, a chat figure) demands 'full',
// and 'full' is never replaced by a subset again, so a subset can never be what a stranger renders with.
type PreviewCss = { css: string; absoluteCss: string };
type PreparedPreviewCss = PreviewCss & ({ primary: true } | { primary?: false; baseCss: string; paletteCss: string });
type FetcherState = { fetched: Record<string, Promise<string>>; registering: Record<string, Promise<void>>; latticeReady: Promise<void> | null; baseMode: 'none' | 'subset' | 'full'; baseVersion: number; subsetReady: Promise<void> | null; katexWanted: boolean; katexActive: boolean; katexReady: Promise<void> | null; previewCss?: Promise<PreviewCss | undefined>; preparedPreview?: Promise<PreparedPreviewCss | undefined> };
const sharedState = new Map<string, FetcherState>();
function stateFor(themeBase: string): FetcherState {
	let s = sharedState.get(themeBase);
	if (!s) {
		s = { fetched: {}, registering: {}, latticeReady: null, baseMode: 'none', baseVersion: 0, subsetReady: null, katexWanted: false, katexActive: false, katexReady: null };
		sharedState.set(themeBase, s);
	}
	return s;
}
/** Test-only: clear the module-level shared cache so each case starts isolated (the shared
 *  cache is the production contract; tests reset it in beforeEach). Not for runtime use. */
export function __resetThemeFetcherCache(): void {
	sharedState.clear();
}

export function createThemeFetcher(themeBase: string, opts: { styles?: StyleLoader } = {}) {
	const state = stateFor(themeBase);
	const styles = opts.styles;
	const fetched = state.fetched; // theme name → Promise<cssText>, SHARED across hosts of this themeBase

	/** Fetch `<themeBase><name>.css` once; cache the Promise per name. */
	function fetchTheme(name: string): Promise<string> {
		if (!fetched[name]) {
			const read = (filename: string) => fetch(themeBase + filename)
				.then((r) => {
					if (!r.ok) throw Object.assign(new Error('theme ' + name + ' (' + r.status + ')'), { status: r.status });
					return r.text();
				});
			const timed = (css: string, prepared: boolean) => {
				const measured = name === 'lattice' && typeof window !== 'undefined' && window.__studioConcurrentExperiment;
				if (measured) performance.mark('studio-experiment-theme-rewrite-start');
				try {
					return prepared ? materializeThemeFontUrls(css, themeBase) : rewriteThemeFontUrls(css, themeBase);
				} finally {
					if (measured) performance.mark('studio-experiment-theme-rewrite-end');
				}
			};
			const readOriginal = () => read(name + '.css').then(css => timed(css, false));
			const prepared = name === 'lattice' && typeof window !== 'undefined' && window.__studioPrecomputedThemeExperiment;
			fetched[name] = (prepared
				? read(PREPARED_THEME_FILE).then(css => timed(css, true)).catch(readOriginal)
				: readOriginal())
				// Evict transient failures. Missing optional palette assets still use the negative cache.
				.catch((e) => {
					if (e?.status !== 404) delete fetched[name];
					throw e;
				});
		}
		return fetched[name];
	}

	// lattice.css bakes in KaTeX's OWN 20 `@font-face` rules unconditionally, and the
	// engine force-loads EVERY declared face at runtime boot (lib/core/font-settle.js —
	// a first overflow measurement must not be taken against fallback metrics). Net
	// effect: ~254KB of math woff2 downloaded into the preview frame of a deck with no
	// math in it (2026-08-17 loading audit §3, §9.6). They are stripped at REGISTRATION
	// and put back by `ensureKatexFaces()` the moment a source actually contains math —
	// callers await that before the render, so the first math slide already has them and
	// there is no fallback-font flash. Stripping here and not in `dist/lattice.css` is
	// deliberate: that file is a PUBLISHED export artifact (package.json `files`,
	// consumed by the runtime, the engine and the PDF path) whose self-hosted KaTeX is
	// what makes math render with zero network. Editing it would change exported bytes
	// and trip the export sign-off gate; this seam is docs-only.
	// The 20 rules are contiguous and each is a self-delimited `@font-face{…}` block, so
	// the match cannot run past its own rule.
	function latticeCssFor(css: string): string {
		return state.katexWanted ? css : stripKatexFaces(css);
	}

	async function preparePreviewCss(primary = false): Promise<PreparedPreviewCss | undefined> {
		// The artifact is authored by the build for this versioned, same-origin theme tree.
		if (!/^\/playground\/v\/[a-f0-9]{12}\/themes\/$/.test(themeBase)) return undefined;
		const preview = state.previewCss ??= fetch(themeBase + PREPARED_PREVIEW_FILE)
			.then(response => {
				if (!response.ok) throw new Error('Prepared preview stylesheet unavailable');
				return response.text();
			})
			.then(template => ({
				css: materializeThemeFontUrls(template, themeBase),
				absoluteCss: materializeThemeFontUrls(template, new URL(themeBase, document.baseURI).href),
			}))
			.catch(() => undefined);
		if (primary) {
			const stylesheet = await preview;
			return stylesheet && { ...stylesheet, primary: true };
		}
		return state.preparedPreview ??= Promise.all([preview, fetchTheme('lattice'), fetchTheme('cuoio')])
			.then(([stylesheet, base, paletteCss]) => stylesheet && { ...stylesheet, baseCss: stripKatexFaces(base), paletteCss })
			.catch(() => undefined);
	}

	/**
	 * Re-register `lattice` WITH its KaTeX faces. Idempotent; call (and await) before
	 * rendering a source that contains math. Once wanted, every later registration —
	 * including the eviction-repair paths below — keeps them, because `latticeCssFor`
	 * reads the flag.
	 */
	function ensureKatexFaces(): Promise<void> {
		const PG = window.LatticePlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		if (state.katexWanted && state.katexReady) return state.katexReady;
		// `katexWanted` gates what `latticeCssFor` emits, so it must be set BEFORE the
		// fetch resolves — any registration racing this one has to carry the faces too.
		// `katexActive` is what `katexFacesActive()` reports, and it must flip only AFTER
		// `addThemes` has actually landed: it feeds other hosts' patch signature, and a
		// host that stamps `K` onto a frame still composed from the STRIPPED base will
		// later patch math into it without rewriting the <style> — fallback metrics, the
		// exact failure the signature exists to prevent.
		state.katexWanted = true;
		state.katexReady = fetchTheme('lattice')
			.then((css) => {
				// addThemes overwrites by name, so this replaces the stripped registration. It is the
				// whole sheet, so the engine now holds 'full' whatever it held before.
				setBase(PG, css, 'full');
				state.katexActive = true;
			})
			.catch((e) => {
				state.katexReady = null; // let a later math render retry
				state.katexActive = false;
				throw e;
			});
		return state.katexReady;
	}

	/**
	 * True once the KaTeX faces have been put back into the registered base. Preview hosts
	 * fold this into their patch signature: the faces live in the COMPOSED stylesheet, and
	 * the cheap body-patch path deliberately does not rewrite that <style> — so without a
	 * signature change the first math render after registration would patch in math HTML
	 * over a stylesheet that still has no math faces, and the math would paint in fallback
	 * metrics. Measured exactly that way before this was threaded through.
	 */
	function katexFacesActive(): boolean {
		return state.katexActive;
	}

	/** True once the engine reports the named theme is registered. */
	function has(name: string): boolean {
		return Boolean(window.LatticePlayground?.hasTheme(name));
	}

	/** Register `css` as THE base and count it: a render that began under an earlier base is stale (see `growBase`). */
	function setBase(PG: NonNullable<Window['LatticePlayground']>, css: string, mode: 'subset' | 'full'): void {
		PG.addThemes([{ name: 'lattice', css }]);
		state.baseMode = mode;
		state.baseVersion++;
	}

	/** Register the WHOLE base `lattice.css` contract exactly once. */
	function ensureFullBase(): Promise<void> {
		const PG = window.LatticePlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		if (!state.latticeReady) {
			state.latticeReady = fetchTheme('lattice')
				.then((css) => {
					setBase(PG, latticeCssFor(css), 'full');
				})
				.catch((e) => { if (e?.status !== 404) state.latticeReady = null; throw e; }); // self-heal transient only (keep a 404 negatively cached)
		}
		// Eviction-safe: the memo is now page-lifetime-shared, so it must not outlive the engine's
		// truth. If a future engine-side eviction (audit fix D — ThemeStore.byName bounding) drops
		// the base after the memo resolved, re-add from the shared CSS (a hasTheme() Map.has + no-op
		// when present — negligible on the hot path). Without this, the shared memo would say
		// "registered" forever and strip the render (Munger inversion on Fix A).
		return state.latticeReady.then(() => {
			// A subset registered AFTER the full sheet's memo resolved (the loader ran first) would
			// leave the memo saying 'full' while the engine holds a subset: re-assert the whole sheet.
			if (!PG.hasTheme('lattice') || state.baseMode !== 'full') return fetchTheme('lattice').then((css) => { setBase(PG, latticeCssFor(css), 'full'); });
		});
	}

	/** The loader's floor (index + always-needed modules), registered as the base. Never over a full base. */
	function ensureSubsetBase(): Promise<void> {
		const PG = window.LatticePlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		if (!styles) return ensureFullBase();
		if (!state.subsetReady) {
			state.subsetReady = styles.ready().catch((e) => { state.subsetReady = null; throw e; });
		}
		return state.subsetReady.then(() => {
			// Decided synchronously with the write: a full base that landed while the floor was
			// fetching must win, and a base the engine dropped is registered again.
			if (state.baseMode === 'full' && PG.hasTheme('lattice')) return;
			if (state.baseMode === 'subset' && PG.hasTheme('lattice')) return;
			setBase(PG, latticeCssFor(rewriteThemeFontUrls(styles.css(), themeBase)), 'subset');
		});
	}

	/** Register the base contract: the loader's subset when this fetcher has one, else the whole sheet. */
	function ensureBase(): Promise<void> {
		if (!styles) return ensureFullBase();
		// The loader failing (index 404, a module fetch error) must cost bytes, never the render.
		return ensureSubsetBase().catch(() => ensureFullBase());
	}

	/**
	 * Scan the slides the engine rendered and bring in the style modules they need. Resolves true when
	 * the registered base changed, so the caller must render again for a fresh sheet. False
	 * when the base is the whole sheet already (another consumer demanded it), or nothing new is needed.
	 */
	async function growBase(html: string, renderedUnder: number = state.baseVersion, sheetText = ''): Promise<boolean> {
		const PG = window.LatticePlayground;
		if (!styles || !PG) return false;
		// A base registered since the render began (a stranger's whole sheet, another render's modules)
		// means the sheet that render holds is stale even when this scan finds nothing new.
		const stale = () => state.baseVersion !== renderedUnder;
		if (state.baseMode === 'full' && PG.hasTheme('lattice')) return stale();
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
		setBase(PG, latticeCssFor(rewriteThemeFontUrls(styles.css(), themeBase)), 'subset');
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
	 * Register lattice + the requested palette (+ its `-dark` companion when in
	 * dark mode), each fetched/registered at most once. Mirrors the inline
	 * ensureThemes every single-slide host used.
	 */
	// Register a theme AND the transitive theme-name `@import` closure it needs.
	// The engine's resolveThemeImports only inlines an import whose target is
	// already registered, so a multi-level chain (e.g. a11y-deuteranopia →
	// a11y-base → onyx → lattice) renders STRIPPED unless every link is present.
	// Follows bare `@import 'name'` directives (url() font imports are ignored);
	// `lattice` routes through ensureBase(). Each name registered at most once.
	const registering = state.registering;
	function register(name: string): Promise<void> {
		const PG = window.LatticePlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		if (name === 'lattice') return ensureBase();
		if (!registering[name]) {
			registering[name] = fetchTheme(name)
				.then((css) => {
					if (!PG.hasTheme(name)) PG.addThemes([{ name, css }]);
					// The engine inlines a theme-name `@import` only if its target is already
					// registered, so a multi-level chain (a11y-deuteranopia → a11y-base → onyx
					// → lattice) renders STRIPPED unless every link is present. The chain is
					// DECLARED (manifest `extends`, baked into THEME_EDGES) rather than
					// re-derived from the fetched CSS. A name absent from the catalog has no
					// declared parent, so its chain is itself — correct, and the only answer
					// available without parsing. `lattice` routes via ensureBase.
					const deps = themeChain(name, THEME_EDGES).filter((d: string) => d && d !== name);
					return Promise.all([ensureBase(), ...deps.map(register)]).then(() => undefined);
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

	function ensure(palette: string, mode: 'light' | 'dark'): Promise<void> {
		const PG = window.LatticePlayground;
		if (!PG) return Promise.reject(new Error('engine not ready'));
		// The base is asked for on EVERY call, not only inside the palette's first registration: a
		// palette another fetcher registered earlier resolves from the memo, and without this a
		// consumer with no loader would render against the subset that fetcher left in the engine.
		const jobs: Promise<void>[] = [register(palette), ensureBase()];
		if (mode === 'dark') jobs.push(register(palette + '-dark').catch(() => {}));
		return Promise.all(jobs).then(() => undefined);
	}

	return { fetch: fetchTheme, ensure, ensureBase, preparePreviewCss, prefetchFloor: styles ? () => styles.ready() : undefined, growBase, backstop, baseVersion, baseSignature, ensureKatexFaces, katexFacesActive, has };
}

export type ThemeFetcher = ReturnType<typeof createThemeFetcher>;
