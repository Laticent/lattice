/**
 * The connected Google account as the Studio sees it: one small store the account chip, the Library and
 * (slice 6) the sync engine read. Design §4.2, §9.2 and rulings 9, 10 and 14 of
 * engineering/decisions/2026-11-22-local-first-drive-storage.md.
 *
 * Phases:
 * - `disconnected`: no account kept here.
 * - `connecting`: Google's window is open, or the profile is being read.
 * - `connected`: an account is kept here and this tab's token context holds a valid token.
 * - `paused`: an account is kept here but this tab holds no valid token (a fresh tab, an expiry, a revoke).
 *   Local work never waits on it. Only a storage click renews (ruling 9): `renew()`.
 * - `mismatch`: Google signed in a different account from the one kept here. Nothing uses the new token
 *   until the person chooses (ruling 10): `switchToOther()` or `keepMine()`.
 *
 * The token itself never enters this store: `connect` and `renew` hand Google's reply straight to the
 * token context (`client.ts`) and drop it.
 */
import { ACCOUNT_KEY, clearAccount, readAccount, type StoredAccount, writeAccount } from './account-store';
import { tokenContext } from './client';
import { clientId } from './config';
import { type GisFailure, gisReady, preloadGis, requestToken, type TokenReply } from './gis';
import { type DriveProfile, TokenError, type TokenStatus } from './protocol';

export type Phase = 'disconnected' | 'connecting' | 'connected' | 'paused' | 'mismatch';
export type Person = { name: string; photo: string | null; permissionId: string };

export type AccountState = {
	phase: Phase;
	/** The account kept in this browser, if any. */
	account: StoredAccount | null;
	/** In `mismatch`: the account Google just signed in. */
	other: Person | null;
	/** The last thing that went wrong, in words for the chip; cleared by the next success. */
	error: string | null;
	/** Why the phase is `paused`: a tab that never held a token, a lapse, or a revoke at Google. Null otherwise. */
	pausedBy: 'fresh' | 'expired' | 'revoked' | null;
};

export type AccountDeps = {
	context: Pick<typeof tokenContext, 'adopt' | 'profile' | 'signOut' | 'drop' | 'status' | 'confirm' | 'discard'>;
	gis: { ready(): boolean; preload(): Promise<unknown>; request(clientId: string, prompt: '' | 'consent'): Promise<TokenReply> };
	clientId: string;
	now(): number;
	read(): StoredAccount | null;
	write(a: StoredAccount): void;
	clear(): void;
	setTimer(fn: () => void, ms: number): unknown;
	clearTimer(t: unknown): void;
};

const FAILURE_WORDS: Record<GisFailure | 'setup', string> = {
	blocked: 'Your browser blocked Google’s sign-in window. Click again to open it.',
	closed: 'The Google window closed before sign-in finished.',
	denied: 'Google sign-in was canceled.',
	unavailable: 'Google sign-in could not load. Check your connection and try again.',
	error: 'Google sign-in failed. Try again.',
	setup: 'Google sign-in is not set up on this copy of Lattice yet.',
};

/** The photo's bytes as a `data:` URL, the form the account store keeps. */
export function photoDataUrl(photo: DriveProfile['photo']): string | null {
	if (!photo) return null;
	const bytes = new Uint8Array(photo.bytes);
	let bin = '';
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return `data:${photo.type};base64,${btoa(bin)}`;
}

export function createDriveAccount(deps: AccountDeps) {
	const stored = deps.read();
	let state: AccountState = { phase: stored ? 'paused' : 'disconnected', account: stored, other: null, error: null, pausedBy: stored ? 'fresh' : null };
	const listeners = new Set<() => void>();
	let expiry: unknown = null;
	/** When this tab's token lapses, by the store's clock: read synchronously by `renew`, which a timer that slept cannot be. */
	let expiresAt: number | null = null;
	/** Bumped by every request and every change of account, so a reply that lands after a newer one (or a disconnect) is ignored. */
	let generation = 0;

	const set = (patch: Partial<AccountState>) => {
		state = { ...state, ...patch };
		for (const fn of listeners) fn();
	};

	const armExpiry = (s: TokenStatus) => {
		if (expiry !== null) deps.clearTimer(expiry);
		expiry = null;
		expiresAt = s.valid ? s.expiresAt : null;
		if (expiresAt === null) return;
		expiry = deps.setTimer(() => {
			expiry = null;
			if (state.phase === 'connected') set({ phase: 'paused', pausedBy: 'expired' });
		}, Math.max(0, expiresAt - deps.now()));
	};

	/** A connected phase whose token has lapsed (a laptop that slept past the timer) reads as paused. */
	const settle = () => {
		if (state.phase === 'connected' && expiresAt !== null && deps.now() >= expiresAt) set({ phase: 'paused', pausedBy: 'expired' });
	};

	const words = (err: unknown): string => {
		if (typeof err === 'string' && err in FAILURE_WORDS) return FAILURE_WORDS[err as GisFailure];
		if (err instanceof TokenError) {
			if (err.code === 'scope') return 'Lattice needs access to its own Drive files. Connect again and leave that box ticked.';
			if (err.code === 'network') return 'Could not reach Google Drive. Check your connection and try again.';
			if (err.code === 'context') return 'Reload the page to connect. Lattice was updated since this page opened.';
		}
		return FAILURE_WORDS.error;
	};

	const fail = (err: unknown, gen: number) => {
		if (gen !== generation) return;
		const revoked = err instanceof TokenError && (err.code === 'revoked' || err.code === 'scope');
		set({ phase: state.account ? 'paused' : 'disconnected', other: null, error: words(err), pausedBy: state.account ? (revoked ? 'revoked' : (state.pausedBy ?? 'expired')) : null });
	};

	/** Google's reply → the token context → the profile. The reply's token is dropped here. */
	const take = async (reply: TokenReply, gen: number) => {
		const token = reply.access_token ?? '';
		reply.access_token = undefined;
		if (gen !== generation) {
			// Disconnect, another tab, or a newer request came first: the reply is revoked, never adopted.
			await deps.context.discard(token);
			return;
		}
		const kept = state.account;
		// The worker is told which account it may work for (ruling 10): a different one gets only about.get.
		let status = await deps.context.adopt(token, Number(reply.expires_in), reply.scope ?? '', kept?.permissionId ?? null);
		let profile: DriveProfile;
		try {
			// The photo is fetched on a first connect only; a renewal keeps the copy already here.
			profile = await deps.context.profile(!kept);
		} catch (err) {
			// Adopted but unusable: forget it rather than leave a live token nobody holds a phase for.
			if (gen === generation) await deps.context.drop();
			throw err;
		}
		if (gen !== generation) {
			if (state.phase === 'disconnected') await deps.context.signOut();
			return;
		}
		status = await deps.context.status();
		if (kept && kept.permissionId !== profile.permissionId) {
			set({ phase: 'mismatch', other: { name: profile.name, photo: null, permissionId: profile.permissionId }, error: null });
			return;
		}
		const account: StoredAccount = { v: 1, name: profile.name, photo: kept ? kept.photo : photoDataUrl(profile.photo), permissionId: profile.permissionId, connectedAt: kept?.connectedAt ?? deps.now() };
		deps.write(account);
		armExpiry(status);
		set({ phase: 'connected', account, other: null, error: null, pausedBy: null });
	};

	const ask = (prompt: '' | 'consent') => {
		const gen = ++generation;
		if (!deps.clientId) {
			fail('setup', gen);
			return Promise.resolve();
		}
		set({ phase: 'connecting', error: null });
		// Synchronously inside the click when GIS is loaded; otherwise load it first, and a browser that then
		// blocks the window gets `blocked` and a second click.
		const reply = deps.gis.ready() ? deps.gis.request(deps.clientId, prompt) : deps.gis.preload().then(() => deps.gis.request(deps.clientId, prompt));
		return reply.then((r) => take(r, gen)).catch((err) => fail(err, gen));
	};

	/** Revoke and forget this tab's token; says so when Google could not be reached (it lapses within the hour). */
	const signOut = async (gen: number) => {
		const ok = await deps.context.signOut();
		if (!ok && gen === generation) set({ error: 'Could not reach Google to cancel the sign-in. It ends on its own within the hour.' });
	};

	return {
		get: () => state,
		/** Re-reads the clock (on focus and when the tab shows): a laptop that slept past the timer reads paused. */
		settle,
		subscribe(fn: () => void) {
			listeners.add(fn);
			return () => {
				listeners.delete(fn);
			};
		},
		/** Loads Google's script ahead of a click, so the click can open the window at once. */
		preload: () => {
			if (deps.clientId) deps.gis.preload().catch(() => {});
		},
		/** The consent dialog's "Continue with Google". Call inside the click. */
		connect: () => ask('consent'),
		/**
		 * A storage click (ruling 9): the account chip, Resume, Sync now, Add from Drive, Review, or opening
		 * the Library. Renews only when an account is kept here and this tab has no valid token.
		 * `quiet` (opening the Library) renews only when all of these hold, so a window never opens that the
		 * person did not just ask for: Google's script is already loaded (never loaded on this path), the
		 * page has a live user activation (`activated`: a Live peer moving your panes is not your click),
		 * and the sign-in lapsed rather than being revoked (a revoke needs the chip, not a surprise consent
		 * screen).
		 */
		renew(opts: { quiet?: boolean; activated?: boolean } = {}) {
			settle();
			if (state.phase !== 'paused' || !state.account) return Promise.resolve();
			if (opts.quiet) {
				if (!deps.gis.ready()) {
					this.preload();
					return Promise.resolve();
				}
				if (opts.activated === false || state.pausedBy === 'revoked') return Promise.resolve();
			}
			return ask('');
		},
		/** Mismatch: use the account Google just signed in, in place of the one kept here. */
		async switchToOther() {
			const other = state.other;
			if (state.phase !== 'mismatch' || !other) return;
			const gen = ++generation;
			const status = await deps.context.confirm(other.permissionId);
			// The other account's photo is fetched now that it is the one kept here.
			const profile = await deps.context.profile(true).catch(() => null);
			if (gen !== generation || state.phase !== 'mismatch') return;
			const account: StoredAccount = { v: 1, name: other.name, photo: photoDataUrl(profile?.photo ?? null), permissionId: other.permissionId, connectedAt: deps.now() };
			deps.write(account);
			armExpiry(status);
			set({ phase: status.valid ? 'connected' : 'paused', account, other: null, error: null, pausedBy: status.valid ? null : 'expired' });
		},
		/**
		 * Mismatch: keep the account kept here. The other account's token is forgotten, NOT revoked: a revoke
		 * ends Lattice's whole grant for that account, which would sign it out on the person's other devices.
		 */
		async keepMine() {
			if (state.phase !== 'mismatch') return;
			++generation;
			set({ phase: 'paused', other: null, pausedBy: 'expired' });
			await deps.context.drop();
		},
		/**
		 * Disconnect (design §9.2): revoke the token at Google, forget it, and delete the name and photo kept
		 * here. Local files stay; "Remove this device's data" is a separate action.
		 */
		async disconnect() {
			const gen = ++generation;
			if (expiry !== null) deps.clearTimer(expiry);
			expiry = null;
			expiresAt = null;
			deps.clear();
			set({ phase: 'disconnected', account: null, other: null, error: null, pausedBy: null });
			await signOut(gen);
		},
		/** A Drive call answered 401 or found the token lapsed (slice 6): renew on the next storage click. */
		lost(cause: 'revoked' | 'expired' = 'revoked') {
			if (state.phase === 'connected') set({ phase: 'paused', pausedBy: cause });
		},
		/** Another tab connected, switched or disconnected: follow it. A disconnect there signs this tab out too. */
		storageChanged() {
			const now = deps.read();
			if (!now) {
				if (state.account) {
					const gen = ++generation;
					expiresAt = null;
					set({ phase: 'disconnected', account: null, other: null, error: null, pausedBy: null });
					void signOut(gen);
				}
				return;
			}
			if (state.account && now.permissionId !== state.account.permissionId) {
				// Another tab switched accounts: this tab's token is for the old one, so it is dropped.
				++generation;
				expiresAt = null;
				set({ phase: 'paused', account: now, other: null, pausedBy: 'expired' });
				void deps.context.drop();
				return;
			}
			set({ account: now, phase: state.phase === 'disconnected' ? 'paused' : state.phase, pausedBy: state.phase === 'disconnected' ? 'fresh' : state.pausedBy });
		},
	};
}

export type DriveAccount = ReturnType<typeof createDriveAccount>;

let shared: DriveAccount | null = null;

/** The one account store a tab uses. */
export function driveAccount(): DriveAccount {
	if (shared) return shared;
	const a = createDriveAccount({
		context: tokenContext,
		gis: { ready: gisReady, preload: preloadGis, request: requestToken },
		clientId: clientId(),
		now: Date.now,
		read: readAccount,
		write: writeAccount,
		clear: clearAccount,
		setTimer: (fn, ms) => setTimeout(fn, ms),
		clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
	});
	if (typeof window !== 'undefined') {
		window.addEventListener('storage', (e) => {
			if (e.key === ACCOUNT_KEY || e.key === null) a.storageChanged();
		});
		window.addEventListener('focus', a.settle);
		document.addEventListener('visibilitychange', a.settle);
	}
	shared = a;
	return a;
}
