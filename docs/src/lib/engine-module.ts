// A MODULE OF THE ENGINE'S BUILD, AND THE SECOND FOLDER IT CAN COME FROM.
//
// The engine and its siblings (`esm/engine.js`, `esm/lint.js`, `esm/inline-editors.js`, …) import some 50 shared files, and a
// browser can lose any of them on the way (seen offline in Safari, #4786). A FAILED import() IS CACHED for the page's lifetime: the
// module map keeps the failure, so importing the same address again rejects at once without a fetch (measured on Chromium,
// WebKit and Gecko, PR #3385). A new query on the entry, `engine.js?retry=1`, is a new address for the entry alone. The files it
// imports keep theirs, and Safari, with some builds of the others, goes on remembering that one of them failed until the page goes.
//
// So the second try is for the same file in a second FOLDER: `/playground/r<n>/v/<hash>/…` for `/playground/v/<hash>/…`. Every
// import in there is relative, so every file is new to the page. The folder exists only in the service worker (public/sw.js
// `SECOND_FOLDER`), which answers from the plain copies it holds. Without a worker there is no second folder.
//
// THE PRICE: a shared file that had already run runs again, as a second module with its own state. That is harmless before the engine
// is up. After, a chart has to register with the engine that draws, so the folder then names it: `/playground/r<n>e<m>/…`, with
// the engine's own folder number (0 is the plain one). There the worker answers each file the engine runs with a line that
// passes on the engine's copy, and only the rest is loaded anew. Everything that is not a module (fonts, styles, plugin scripts,
// frames) stays at the plain address (`engineBase`): the worker does not answer for every frame.

import { engineBase } from './engine-base';

const FOLDER = /\/playground\/(?:r\d+(?:e\d+)?\/)?v\//;
/** The folder number the running engine came from, 0 for the plain one; null while none runs. */
let engineFolder: number | null = null;
/**
 * The last folder number asked for. Never used twice, so no failure is remembered there. It starts at the time, not at 0: real
 * Safari keeps a failure across a reload in the same tab, so the page after a Reload needs numbers the page before never used.
 */
let lastFolder = Date.now();
/** The files whose second try failed too, by plain address. Each gets one, or every edit would ask for 50 files again. */
const spent = new Set<string>();

const plain = (href: string) => href.replace(FOLDER, '/playground/v/');

/** The address for a second try, in a folder this page has not asked yet, or null where there is none. */
export function secondFolder(href: string): string | null {
	if (!navigator.serviceWorker?.controller || !FOLDER.test(href) || spent.has(plain(href))) return null;
	return href.replace(FOLDER, `/playground/r${++lastFolder}${engineFolder === null ? '' : `e${engineFolder}`}/v/`);
}

/** The second try for this file failed: no more of them, until the person asks (`allowSecondTries`). */
export function secondTryFailed(href: string): void {
	spent.add(plain(href));
}

/** The person pressed Retry. */
export function allowSecondTries(): void {
	spent.clear();
}

/** The engine came up from `href`: its charts have to come from the same folder. */
export function engineCameFrom(href: string): void {
	engineFolder = Number(/\/playground\/r(\d+)\/v\//.exec(href)?.[1] ?? 0);
}

/** The directory the engine's sibling MODULES load from, or null before an engine is loaded. */
export function engineModuleBase(): string | null {
	const base = engineBase();
	return base?.replace(FOLDER, engineFolder ? `/playground/r${engineFolder}/v/` : '/playground/v/') ?? null;
}

/** `load(href)`, and once more from a second folder when that fails. Rejects with the last failure. */
export async function withSecondFolder<T>(href: string, load: (href: string) => Promise<T>): Promise<T> {
	try {
		return await load(href);
	} catch (cause) {
		const second = secondFolder(href);
		if (!second) throw cause;
		return await load(second).catch((e) => {
			secondTryFailed(href);
			throw e;
		});
	}
}

/** For tests. */
export function resetEngineFolders(): void {
	engineFolder = null;
	lastFolder = 0;
	spent.clear();
}
