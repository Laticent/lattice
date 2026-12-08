// On-demand loader for a plugin's BROWSER LIBRARY (the manifest's `assets.library`, spec/LPM.md §3.5): a script the
// build stages beside the engine as `lattice-<library>.js`, kept out of the engine bundle so a deck that does not use
// the plugin never pays for it. The math plugin's KaTeX is one today. A classic <script>, a per-URL promise and a
// bounded poll: the same idiom load-engine.ts's ensureEngine and ensure-plugin-data.ts use.
//
// This file names no plugin and no library. Which plugins have a library, and what their scripts are called, come from
// lib/plugins/assets.generated.mjs; whether a deck uses one, from the plugin itself (./plugin-use.ts). The script says
// it is ready on `window.__latticeLibraryReady[<library>]` once it has registered with the host's stub.
//
// Idempotent: a module-level singleton keyed by URL.
import { STUDIO_ASSETS } from '../../../lib/plugins/assets.generated.mjs';
import { engineBase, scriptTagFor } from './engine-base';
import { pluginsUsed } from './plugin-use';

const loaders = new Map<string, Promise<void>>();
const POLL_MS = 50;
const MAX_ATTEMPTS = 200; // ~10 s at POLL_MS, matching ensureEngine's bound.

const LIBRARIES = STUDIO_ASSETS.filter((a) => a.library && a.script) as unknown as ReadonlyArray<{ plugin: string; library: string; script: string }>;

const ready = (library: string): boolean => typeof window !== 'undefined' && Boolean(window.__latticeLibraryReady?.[library]);

/**
 * The libraries a deck needs. `outsideCode`: only for use outside code (the warm-up's question: a deck that WRITES ABOUT
 * the syntax in a code span renders none of it), falling back to `detect` for a plugin that answers no such query.
 */
export function pluginLibrariesFor(source: string, opts: { outsideCode?: boolean } = {}): string[] {
	const used = pluginsUsed(source, LIBRARIES.map((l) => l.plugin), opts);
	return LIBRARIES.filter((l) => used.includes(l.plugin)).map((l) => l.library);
}

/** The URL of a library's script beside `base` (the engine's own directory), or null for a library no plugin declares. */
export function pluginLibraryUrl(library: string, base: string | null = engineBase()): string | null {
	const row = LIBRARIES.find((l) => l.library === library);
	return row && base !== null ? `${base}${row.script}` : null;
}

/** The script URLs a deck needs, for a warm-up's fetch list. */
export function pluginLibraryUrls(source: string, opts?: { outsideCode?: boolean }, base: string | null = engineBase()): string[] {
	return pluginLibrariesFor(source, opts).flatMap((l) => pluginLibraryUrl(l, base) ?? []);
}

/** Every library is loaded (or was never needed): a render may run. */
export function pluginLibrariesReady(libraries: readonly string[]): boolean {
	return libraries.every(ready);
}

/**
 * Load one library's script and resolve once it says it is ready. Refused unless the URL shares this page's origin and
 * scheme: every library lives beside the engine.
 */
export function ensurePluginLibrary(library: string, url: string | null = pluginLibraryUrl(library)): Promise<void> {
	if (typeof window === 'undefined' || ready(library)) return Promise.resolve();
	if (!url) return Promise.reject(new Error(`plugin library URL refused: no "${library}" script beside the engine`));
	const existing = loaders.get(url);
	if (existing) return existing;
	// The barrier is INLINE at the sink because CodeQL js/xss-through-dom reads it here and not through a helper: an empty
	// URL, or one holding a quote, angle bracket, backtick, backslash or whitespace, is refused; the rest is resolved and
	// refused unless it shares this page's origin AND scheme (which also turns away `javascript:`, `data:` and a
	// same-origin `blob:`). Only the resolved href reaches the sink.
	let resolved: URL | null = null;
	try {
		if (url && !/[<>"'`\\\s]/.test(url)) resolved = new URL(url, window.location.href);
	} catch {
		// an unparseable URL is refused just below
	}
	if (resolved === null || resolved.origin !== window.location.origin || resolved.protocol !== window.location.protocol) return Promise.reject(new Error(`plugin library URL refused: ${url}`));
	const safeSrc = resolved.href;

	const p = new Promise<void>((resolve, reject) => {
		let attempts = 0;
		let t: ReturnType<typeof setInterval> | undefined;
		const fail = (msg: string) => {
			// Stop polling too: a failed load used to leave the interval reading `window` for ~10 s after the reject.
			clearInterval(t);
			loaders.delete(url); // allow a later call to retry
			reject(new Error(msg));
		};
		const finish = () => {
			if (!ready(library)) return false;
			// Stop polling here too: a poll left running after the load event resolved read `window` on its next tick,
			// after a test environment had gone (an unhandled "window is not defined" that failed docs-build).
			clearInterval(t);
			resolve();
			return true;
		};
		if (!scriptTagFor('data-lattice-plugin-library', safeSrc)) {
			const s = document.createElement('script');
			s.src = safeSrc;
			s.defer = true;
			s.setAttribute('data-lattice-plugin-library', library);
			s.addEventListener('load', () => finish());
			s.addEventListener('error', () => fail(`plugin library failed to load: ${url}`));
			document.head.appendChild(s);
		}
		if (finish()) return;
		t = setInterval(() => {
			if (finish()) return;
			if (++attempts >= MAX_ATTEMPTS) fail(`plugin library load timed out: ${url}`);
		}, POLL_MS);
	});
	loaders.set(url, p);
	return p;
}

/**
 * Load every library a deck uses, before its render. Best-effort: a library that fails leaves its plugin's spans as
 * their source for that pass (the plugin's declared degradation), and a later render tries again.
 */
export async function ensurePluginLibraries(source: string): Promise<void> {
	await Promise.all(pluginLibrariesFor(source).map((l) => ensurePluginLibrary(l).catch(() => {})));
}
