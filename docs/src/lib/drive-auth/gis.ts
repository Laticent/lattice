/**
 * Google Identity Services' token model (design §4.2, ruling 1): no server, no client secret. The
 * script loads only when the Drive flag is on and a storage surface opens (`preloadGis`), so
 * `requestToken` can open Google's window inside the click that asked for it: a popup opened after an
 * await is blocked.
 *
 * The token arrives in this page's callback, the one moment it exists outside the token worker. The
 * callback hands it to the worker and drops its reference (`account.ts`); see design §9.2 for why the
 * token model cannot avoid that moment and the broker (slice 9) removes it.
 */
import { DRIVE_FILE_SCOPE } from './protocol';

export const GIS_SRC = 'https://accounts.google.com/gsi/client';

export type TokenReply = { access_token?: string; expires_in?: number | string; scope?: string; error?: string; error_description?: string };
type ErrorReply = { type?: string; message?: string };
type TokenClient = { requestAccessToken(o?: { prompt?: string; login_hint?: string }): void };
export type Gis = { accounts: { oauth2: { initTokenClient(c: { client_id: string; scope: string; callback: (r: TokenReply) => void; error_callback?: (e: ErrorReply) => void }): TokenClient } } };

/** Why a token request ended without a token. `blocked`: the browser refused the popup. */
export type GisFailure = 'blocked' | 'closed' | 'denied' | 'unavailable' | 'error';

let loading: Promise<Gis> | null = null;
let ready: Gis | null = null;

/** GIS as Google's own script defined it: a `google` global with no script of ours behind it is not trusted. */
function present(): Gis | null {
	if (typeof document !== 'undefined' && !document.querySelector(`script[src="${GIS_SRC}"]`)) return null;
	const g = (globalThis as { google?: Gis }).google;
	return g?.accounts?.oauth2?.initTokenClient ? g : null;
}

/** Starts loading the GIS script once. A failed load can be tried again. */
export function preloadGis(): Promise<Gis> {
	const now = ready ?? present();
	if (now) {
		ready = now;
		return Promise.resolve(now);
	}
	if (loading) return loading;
	loading = new Promise<Gis>((resolve, reject) => {
		const s = document.createElement('script');
		s.src = GIS_SRC;
		s.async = true;
		s.onload = () => {
			const g = present();
			if (g) {
				ready = g;
				resolve(g);
			} else reject(new Error('Google sign-in loaded without its token client'));
		};
		s.onerror = () => reject(new Error('Google sign-in could not load'));
		document.head.appendChild(s);
	}).catch((err) => {
		loading = null;
		throw err;
	});
	return loading;
}

/** Whether `requestToken` can open Google's window synchronously right now. */
export const gisReady = (): boolean => (ready ?? present()) !== null;

let client: { id: string; tc: TokenClient } | null = null;
let waiter: { resolve: (r: TokenReply) => void; reject: (f: GisFailure) => void } | null = null;

/**
 * Asks Google for a drive.file token. Call it synchronously inside a click. `prompt: ''` renews quietly
 * when the person already agreed (the window opens and closes on its own); `'consent'` shows the screen.
 * `hint`: the kept account's email, so Google picks that account instead of showing its chooser (ruling 14,
 * amended 2026-12-11). Without one, Google's chooser appears.
 */
export function requestToken(clientId: string, prompt: '' | 'consent', hint?: string | null): Promise<TokenReply> {
	const g = ready ?? present();
	if (!g) return Promise.reject<TokenReply>('unavailable' satisfies GisFailure);
	if (!client || client.id !== clientId) {
		const tc = g.accounts.oauth2.initTokenClient({
			client_id: clientId,
			scope: DRIVE_FILE_SCOPE,
			callback: (r) => {
				const w = waiter;
				waiter = null;
				if (!w) return;
				if (r.error) w.reject(r.error === 'access_denied' ? 'denied' : 'error');
				else w.resolve(r);
			},
			error_callback: (e) => {
				const w = waiter;
				waiter = null;
				w?.reject(e.type === 'popup_failed_to_open' ? 'blocked' : e.type === 'popup_closed' ? 'closed' : 'error');
			},
		});
		client = { id: clientId, tc };
	}
	// A request still waiting (its window left open behind this one) is superseded, not left hanging.
	waiter?.reject('closed');
	const p = new Promise<TokenReply>((resolve, reject) => {
		waiter = { resolve, reject };
	});
	client.tc.requestAccessToken(hint ? { prompt, login_hint: hint } : { prompt });
	return p;
}

/** Tests only. */
export function __resetGis() {
	loading = null;
	ready = null;
	client = null;
	waiter = null;
}
