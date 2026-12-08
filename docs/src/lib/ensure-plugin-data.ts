// On-demand loader for a plugin's DATA script (lattice-plugin-<name>.js, built by
// tools/build-plugin-data-bundles.js): the icons plugin's drawings, today. The engine bundle carries
// no plugin's data (tools/build-playground.js stubs lib/plugins/data.generated.js), so a deck that
// uses a data plugin fetches its script once, before its first render, and every later render
// finds it in `globalThis.__latticePluginData` (lib/core/plugin-data.js). The KaTeX provider's
// shape (ensure-plugin-libraries.ts): a classic <script>, a per-URL promise, a bounded poll.
//
// Best-effort: a failed load never fails the render. The plugin's spans stay as the author wrote
// them for that pass, and a later render tries again.

import { DATA_PLUGINS } from '../../../lib/plugins/data-probe.generated.mjs';
import { engineBase } from './engine-base';

declare global {
	interface Window {
		__latticePluginData?: Record<string, unknown>;
	}
}

const loaders = new Map<string, Promise<void>>();
const POLL_MS = 50;
const MAX_ATTEMPTS = 200; // ~10s, the KaTeX provider's bound

function loaded(name: string): boolean {
	return Boolean(window.__latticePluginData && Object.hasOwn(window.__latticePluginData, name));
}

function ensureOne(name: string, url: string): Promise<void> {
	if (loaded(name)) return Promise.resolve();
	const existing = loaders.get(url);
	if (existing) return existing;
	const p = new Promise<void>((resolve, reject) => {
		let attempts = 0;
		let t: ReturnType<typeof setInterval> | undefined;
		const fail = (msg: string) => {
			// Stop polling too: a poll left running after a load error read `window` for ~10 s and, timing out, deleted a
			// later retry's loader (the leak #3070 fixed in the plugin-library loader and load-engine.ts).
			clearInterval(t);
			loaders.delete(url); // a later render retries
			reject(new Error(msg));
		};
		const s = document.createElement('script');
		s.src = url;
		s.defer = true;
		s.setAttribute('data-lattice-plugin-data', name);
		s.addEventListener('error', () => fail(`plugin data failed to load: ${url}`));
		document.head.appendChild(s);
		t = setInterval(() => {
			if (loaded(name)) {
				clearInterval(t);
				resolve();
			} else if (++attempts >= MAX_ATTEMPTS) fail(`plugin data load timed out: ${url}`);
		}, POLL_MS);
	});
	loaders.set(url, p);
	return p;
}

/** A data script's file name, as tools/build-plugin-data-bundles.js writes it — nothing else loads. */
const SAFE_FILE = /^lattice-plugin-[a-z][a-z0-9-]*\.js$/;

/**
 * The directory the engine bundle was loaded from, as a URL — only when it is on this page's own
 * origin and really is the engine (engine-base.ts recognizes only the engine's own file names). The
 * data scripts are staged beside it; an address that says anything else is not ours to follow.
 */
function dataBase(): URL | null {
	const base = engineBase();
	if (base === null) return null;
	let url: URL;
	try {
		url = new URL(base, document.baseURI);
	} catch {
		return null;
	}
	return url.origin === window.location.origin ? url : null;
}

/**
 * Fetch the data of every plugin this deck uses (its `detect`), from beside the engine bundle (the
 * engine's asset directory (engine-base.ts), as
 * docs/scripts/sync-playground-assets.mjs stages them). Never rejects.
 */
export async function ensurePluginData(source: string): Promise<void> {
	if (typeof document === 'undefined') return;
	const base = dataBase();
	if (!base) return;
	const wanted = DATA_PLUGINS.filter((p) => !loaded(p.name) && p.detect(source) && SAFE_FILE.test(p.file));
	await Promise.all(wanted.map((p) => ensureOne(p.name, new URL(p.file, base).href).catch(() => {})));
}

/**
 * Does this deck use a data plugin whose data has not arrived? Then a render of it is a
 * placeholder (its icons still code), and a caller that memoizes renders must not keep it: a hit
 * would serve the placeholder until the deck is edited, however soon the data lands (HARD RULE #25
 * inversion lens on single-slide-render.ts's memo).
 */
export function pluginDataMissing(source: string): boolean {
	if (typeof window === 'undefined') return false;
	return DATA_PLUGINS.some((p) => !loaded(p.name) && p.detect(source));
}
