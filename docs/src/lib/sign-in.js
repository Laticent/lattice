// The sign-in seam: sign in to an external service without the Studio leaving the screen.
// A sibling of `platform.js`, not part of it, because sign-in is reached only from a Connect
// click, so it loads on that click and never at startup. Same rule as every seam: call
// sites use this, never `isDesktop()` on their own.
//
// Plain JavaScript, like platform.js, so Node-run tests can import it.

import { tauri } from './host.js';

// The desktop app's sign-in callback. OpenRouter accepts a localhost callback; the app never
// loads it. The sign-in window stops the navigation the moment the address appears and hands
// the URL back (desktop/src-tauri/src/lib.rs, `sign_in`), so nothing has to listen on it.
export const DESKTOP_SIGN_IN_CALLBACK = 'http://localhost:3000/lattice-studio/oauth';

/** How a sign-in ended, as far as this page can see.
 *  - `navigated`: the WEB host sent this page to the service; it comes back on a new load.
 *  - `returned`: the DESKTOP sign-in window reached the callback; `url` is where it was sent.
 *  - `closed`: the desktop window was closed first, or there was no URL to open.
 *  - `busy`: a desktop sign-in is already open; that one answers. Nothing was started or cleared.
 *  @typedef {{ kind: 'navigated' } | { kind: 'returned', url: string } | { kind: 'closed' } | { kind: 'busy' }} SignInResult */

// ONE DESKTOP SIGN-IN AT A TIME. A second Connect (five buttons can start one) must not call
// `begin` again: that writes a new PKCE verifier over the one the open window's challenge was
// made from, and the first window's code would then be refused. It must not report `closed`
// either, which drops the verifier altogether. So a second call answers `busy` and touches nothing.
/** @type {Promise<SignInResult> | null} */
let desktopPending = null;

/**
 * Sign in to an external service (today, OpenRouter's OAuth PKCE).
 *
 * `begin(callback)` builds the service's sign-in URL for a given callback address.
 *
 * WEB: the page itself goes to the service and comes back to `webCallback` with `?code=`;
 * the Studio finishes the exchange on load (mastro.ts, `resumePendingAuth`).
 *
 * DESKTOP: the main window never leaves the Studio (the owner's call, 2026-10-05: the user
 * should never meet the browser engine). A separate sign-in window shows the service, and
 * this resolves with the callback URL it was sent to.
 *
 * @param {(callback: string) => Promise<string | null>} begin
 * @param {string} webCallback
 * @returns {Promise<SignInResult>}
 */
export async function signIn(begin, webCallback) {
	const host = tauri();
	if (host) {
		if (desktopPending) return { kind: 'busy' };
		const run = (async () => {
			const url = await begin(DESKTOP_SIGN_IN_CALLBACK);
			if (!url) return /** @type {SignInResult} */ ({ kind: 'closed' });
			const back = await host.invoke('sign_in', { url, callback: DESKTOP_SIGN_IN_CALLBACK });
			return /** @type {SignInResult} */ (typeof back === 'string' ? { kind: 'returned', url: back } : { kind: 'closed' });
		})();
		desktopPending = run;
		try {
			return await run;
		} finally {
			desktopPending = null;
		}
	}
	const url = await begin(webCallback);
	if (url) location.href = url;
	return { kind: 'navigated' };
}
