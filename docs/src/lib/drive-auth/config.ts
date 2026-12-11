/**
 * The Google OAuth client the Studio signs in with (design §4.3). A client ID is public by design: Google
 * Identity Services puts it in every request, so it is no secret and belongs in the bundle. The client
 * SECRET never enters this repository (design §4.3, HARD RULE #24's logic).
 *
 * Empty until the owner gives the ID of the "Web application" client whose JavaScript origins are
 * https://lattice.style and http://localhost:4321. With it empty, Connect says sign-in is not set up.
 */
export const GOOGLE_CLIENT_ID = '';

/** On localhost only: a client ID to try before one is committed (`localStorage['lattice:drive-client-id']`). */
export const LOCAL_CLIENT_ID_KEY = 'lattice:drive-client-id';

/**
 * The client ID to use. The committed one wins. Without one, a page served from localhost (a developer's
 * `npm run dev`, the e2e suite) may name its own; lattice.style and every preview ignore that key.
 */
export function clientId(): string {
	if (GOOGLE_CLIENT_ID) return GOOGLE_CLIENT_ID;
	try {
		const loc = globalThis.location;
		// http: as well: the desktop app's `tauri://localhost` has the same hostname and must never read the key.
		if (loc?.protocol !== 'http:' || (loc.hostname !== 'localhost' && loc.hostname !== '127.0.0.1')) return '';
		const id = globalThis.localStorage?.getItem(LOCAL_CLIENT_ID_KEY) ?? '';
		return /^[\w.-]{1,200}$/.test(id) ? id : '';
	} catch {
		return '';
	}
}
