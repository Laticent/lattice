// The platform seam: the one place the Studio asks its HOST for something only the
// operating system can do. Today the host is either a browser tab (the website and
// the installed PWA) or the Feybon Studio desktop app (Tauri, `desktop/`, arriving in slice S2 of #4024).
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

/** True inside the Feybon Studio desktop app. Prefer adding a seam here over branching on this. */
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
		// One dialog at a time. Foundry's layout Export saves three files in a loop, and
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
		const saved = await host.invoke('save_file', bytes, { headers: { 'x-feybon-filename': encodeURIComponent(filename) } });
		return saved ? 'saved' : 'cancelled';
	} catch (err) {
		console.error('[platform] save_file failed', err);
		return 'failed';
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
		await host.invoke('open_pdf', bytes, { headers: { 'x-feybon-filename': encodeURIComponent(filename) } });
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
 * The desktop app's own version, which is not the engine's (`desktop/package.json`). `null` in a
 * browser, or when the app does not answer. This is the command behind Tauri's own
 * `getVersion()`: a built-in one the window's `core:default` permission allows, so it needs no command of ours.
 * @returns {Promise<string | null>}
 */
export async function appVersion() {
	const host = tauri();
	if (!host) return null;
	try {
		return String(await host.invoke('plugin:app|version'));
	} catch (err) {
		console.warn('[platform] the app version could not be read', err);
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

/**
 * The desktop vault's commands (`desktop/src-tauri/src/vault.rs`): the real `Feybon/` folder on disk behind the
 * vault interface (`lib/vault/desktop.ts`, vault slice 10a). Null in a browser, where the vault is OPFS.
 *
 * Bytes travel as raw IPC bodies both ways, never JSON number arrays (the `saveFile` rule); a path that rides with a
 * raw body goes in a header, URI-encoded.
 *
 * @returns {import('./vault/desktop').DesktopCommands | null}
 */
export function vaultHost() {
	const host = tauri();
	if (!host) return null;
	const call = (/** @type {string} */ cmd, /** @type {unknown} */ args, /** @type {{ headers?: Record<string, string> } | undefined} */ options) => host.invoke(cmd, args, options);
	const bytes = async (/** @type {Promise<unknown>} */ p) => {
		const v = await p;
		return v instanceof Uint8Array ? v : new Uint8Array(/** @type {ArrayBuffer} */ (v));
	};
	const withPath = (/** @type {string} */ path) => ({ headers: /** @type {Record<string, string>} */ ({ 'x-feybon-path': encodeURIComponent(path) }) });
	const enc = new TextEncoder();
	return {
		open: () => /** @type {Promise<{ root: string }>} */ (call('vault_open')),
		list: (dir) => /** @type {Promise<import('./vault/desktop').FileStat[]>} */ (call('vault_list', { dir })),
		read: (path) => bytes(call('vault_read', { path })),
		write: (path, data, mustBeNew) => {
			const options = withPath(path);
			if (mustBeNew) options.headers['x-feybon-new'] = '1';
			return /** @type {Promise<import('./vault/desktop').FileStat>} */ (call('vault_write', data, options));
		},
		move: (from, to) => /** @type {Promise<import('./vault/desktop').FileStat>} */ (call('vault_move', { from, to })),
		delete: (path) => /** @type {Promise<void>} */ (call('vault_delete', { path })),
		trash: (path) => /** @type {Promise<void>} */ (call('vault_trash', { path })),
		stash: (path, sha) => /** @type {Promise<void>} */ (call('vault_stash', { path, sha })),
		stashRead: (sha) => bytes(call('vault_stash_read', { sha })),
		stashNames: () => /** @type {Promise<string[]>} */ (call('vault_stash_names')),
		stashDrop: (sha, name) => /** @type {Promise<void>} */ (call('vault_stash_drop', { sha, name })),
		unstash: (sha, path) => /** @type {Promise<import('./vault/desktop').FileStat>} */ (call('vault_unstash', { sha, path })),
		indexLoad: () => /** @type {Promise<string | null>} */ (call('vault_index_load')),
		indexSave: (text) => /** @type {Promise<void>} */ (call('vault_index_save', enc.encode(text))),
		watchNext: () => /** @type {Promise<string[]>} */ (call('vault_watch_next')),
	};
}
