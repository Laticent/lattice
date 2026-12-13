// The platform seam: the one place the Studio asks its HOST for something only the
// operating system can do. Today the host is either a browser tab (the website and
// the installed PWA) or the Lattice Studio desktop app (Tauri, `desktop/`, arriving in slice S2 of #4024).
//
// THE RULE THIS FILE ENFORCES (the Studio desktop line, issue #4024; the reference build is #2354):
// everything drawn inside the window is the Studio's own UI on every host; a seam
// exists only where a web page cannot do the job itself. Saving a file is the first
// such job. A browser saves by clicking a hidden download link; a desktop webview
// has no download manager behind that link (WebKitGTK and WKWebView drop it), so the
// desktop host shows the OS save dialog and writes the bytes in Rust instead.
//
// Opening a file is NOT a seam: `<input type="file">` already raises the native picker
// in WebKitGTK, WKWebView and WebView2, so the Studio's existing inputs work unchanged.
//
// Add a capability here, never at a call site. A caller that checks `isDesktop()` and
// branches on its own is a second seam, and the next port will miss it.
//
// Saves: Studio code calls `components/studio/download.js` (the one download helper). It
// saves in the browser itself and, in the desktop app, calls `saveFile` here. This file
// must not import download.js back, and must stay free of load-time side effects, or the
// bundler starts loading both at the Studio's startup (measured: +1.3 to +2.1KB gz).
//
// Plain JavaScript on purpose: download.js imports it, and the root unit suite loads
// download.js in Node (through export/deck-export.js), which cannot follow an import into
// TypeScript.

/** Did the save happen? `failed` carries no detail on purpose: the caller's only choice is
 *  which toast to show, and the desktop host has already logged the reason.
 *  @typedef {'saved' | 'cancelled' | 'failed'} SaveResult */

import { isDesktop, tauri } from './host.js';

/** True inside the Lattice Studio desktop app. Prefer adding a seam here over branching on this. */
export { isDesktop };

/** @typedef {import('./host.js').TauriInternals} TauriInternals */

/**
 * Save `data` as a file the user keeps, suggesting `filename`.
 *
 * DESKTOP ONLY. In a browser the save belongs to `components/studio/download.js`, which
 * must click its link inside the user's gesture; this returns `failed` there and does
 * nothing, because nothing in the Studio reaches it from a browser.
 *
 * DESKTOP: sends the bytes as a raw IPC body (no JSON/base64 round trip, which would
 * triple a 20MB PDF) to the `save_file` command, which shows the native save dialog and
 * writes the file. The name travels in a header because a raw body has no other field.
 *
 * @param {string} filename
 * @param {Blob} data
 * @returns {Promise<SaveResult>}
 */
export function saveFile(filename, data) {
	const host = tauri();
	if (host) {
		// One dialog at a time. Foundry's component Export saves three files in a loop, and
		// each save_file call runs on its own worker thread, so without the queue every
		// dialog would open at once, stacked on top of each other.
		const run = (desktopQueue ?? Promise.resolve()).then(() => saveDesktop(host, filename, data));
		desktopQueue = run.catch(() => {});
		return run;
	}
	return Promise.resolve('failed');
}

// Created on the first save, not at load: a call at module scope reads as a side effect
// to the bundler, which would then load this module (and download.js) at startup.
/** @type {Promise<unknown> | null} */
let desktopQueue = null;

/** @param {TauriInternals} host @param {string} filename @param {Blob} data @returns {Promise<SaveResult>} */
async function saveDesktop(host, filename, data) {
	try {
		const bytes = new Uint8Array(await data.arrayBuffer());
		const saved = await host.invoke('save_file', bytes, { headers: { 'x-lattice-filename': encodeURIComponent(filename) } });
		return saved ? 'saved' : 'cancelled';
	} catch (err) {
		console.error('[platform] save_file failed', err);
		return 'failed';
	}
}


/**
 * Does Print lay each slide out to the page width here, instead of fitting it to the drawer's
 * sheet with a fixed zoom?
 *
 * True in the Linux desktop app. Its engine, WebKitGTK, prints on the paper its print dialog
 * holds: it ignores CSS `@page` size and margin, and does not break pages between flex items,
 * so a 16:9 deck came out cropped on A4. With the fluid print rules (`buildFluidPrintCss`) every slide
 * takes the page width and keeps its aspect, whatever paper the dialog ends up on, and
 * `preparePrintSheet` hands the dialog the drawer's paper first. Windows (WebView2) and macOS
 * keep the zoom print, which their engines honor.
 *
 * @param {string} [ua] the user agent; a parameter for the unit test
 * @returns {boolean}
 */
export function printsFluid(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
	return isDesktop() && /\bLinux\b/.test(ua) && !/\bAndroid\b/.test(ua);
}

/**
 * Tell the desktop app which paper the next `print()` is for, so its print dialog opens on the
 * drawer's paper with the drawer's 9 mm margins (`print_sheet` in desktop/src-tauri/src/lib.rs).
 * Resolves when the app has it; resolves at once, doing nothing, outside the Linux app. A failure
 * is logged, and the print still runs on the dialog's own paper (the fluid rules keep it whole).
 *
 * @param {{ widthMm: number, heightMm: number, label: string }} sheet
 * @returns {Promise<void>}
 */
export async function preparePrintSheet(sheet) {
	const host = tauri();
	if (!host || !printsFluid()) return;
	try {
		await host.invoke('print_sheet', { sheet });
	} catch (err) {
		console.error('[platform] print_sheet failed', err);
	}
}

/**
 * Open the PDF `data` in the system PDF viewer.
 *
 * DESKTOP ONLY; returns `failed` in a browser, where nothing calls it. The bytes travel
 * as a raw IPC body to the `open_pdf` command, the name in a header, as in `saveFile`.
 * The app opens PDFs only (bytes starting `%PDF-`, a name forced to `.pdf`): the OS would
 * run a script handed to it under another extension.
 *
 * @param {string} filename
 * @param {Blob} data
 * @returns {Promise<'opened' | 'failed'>}
 */
export async function openPdf(filename, data) {
	const host = tauri();
	if (!host) return 'failed';
	try {
		const bytes = new Uint8Array(await data.arrayBuffer());
		await host.invoke('open_pdf', bytes, { headers: { 'x-lattice-filename': encodeURIComponent(filename) } });
		return 'opened';
	} catch (err) {
		console.error('[platform] open_pdf failed', err);
		return 'failed';
	}
}

/** A newer app release. `installsItself` is false for a Linux deb or rpm install, which the
 *  updater cannot replace: the prompt links `page` instead.
 *  @typedef {{ version: string, installsItself: boolean, page: string }} UpdateOffer */

/**
 * Ask the release feed for a newer version of the desktop app. `null` in a browser, when this
 * is the newest, or when the feed cannot be reached (offline is not worth a message).
 * @returns {Promise<UpdateOffer | null>}
 */
export async function checkForUpdate() {
	const host = tauri();
	if (!host) return null;
	try {
		return /** @type {UpdateOffer | null} */ ((await host.invoke('update_check')) ?? null);
	} catch (err) {
		console.warn('[platform] update_check failed', err);
		return null;
	}
}

/**
 * Download the update `checkForUpdate` found, verify its signature, install it and restart
 * the app. Resolves `false` if any step failed; on success the app restarts before it resolves.
 * @returns {Promise<boolean>}
 */
export async function installUpdate() {
	const host = tauri();
	if (!host) return false;
	try {
		await host.invoke('update_install');
		return true;
	} catch (err) {
		console.error('[platform] update_install failed', err);
		return false;
	}
}
