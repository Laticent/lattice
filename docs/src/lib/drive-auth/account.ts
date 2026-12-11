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
};

export type AccountDeps = {
	context: Pick<typeof tokenContext, 'adopt' | 'profile' | 'signOut' | 'drop' | 'status'>;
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
	denied: 'Google sign-in was cancelled.',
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
	let state: AccountState = { phase: stored ? 'paused' : 'disconnected', account: stored, other: null, error: null };
	const listeners = new Set<() => void>();
	let expiry: unknown = null;
	/** Bumped by every request, so a reply that arrives after a newer request (or a disconnect) is ignored. */
	let generation = 0;

	const set = (patch: Partial<AccountState>) => {
		state = { ...state, ...patch };
		for (const fn of listeners) fn();
	};

	const armExpiry = (s: TokenStatus) => {
		if (expiry !== null) deps.clearTimer(expiry);
		expiry = null;
		if (!s.valid || s.expiresAt === null) return;
		expiry = deps.setTimer(() => {
			expiry = null;
			if (state.phase === 'connected') set({ phase: 'paused' });
		}, Math.max(0, s.expiresAt - deps.now()));
	};

	const fail = (err: unknown, gen: number) => {
		if (gen !== generation) return;
		const words = typeof err === 'string' && err in FAILURE_WORDS ? FAILURE_WORDS[err as GisFailure] : err instanceof TokenError && err.code === 'scope' ? 'Lattice needs access to its own Drive files. Connect again and leave that box ticked.' : err instanceof TokenError && err.code === 'network' ? 'Could not reach Google Drive. Check your connection and try again.' : FAILURE_WORDS.error;
		set({ phase: state.account ? 'paused' : 'disconnected', other: null, error: words });
	};

	/** Google's reply → the token context → the profile. The reply's token is dropped here. */
	const take = async (reply: TokenReply, gen: number) => {
		const token = reply.access_token ?? '';
		reply.access_token = undefined;
		const status = await deps.context.adopt(token, Number(reply.expires_in), reply.scope ?? '');
		const profile = await deps.context.profile();
		if (gen !== generation) return;
		const person: Person = { name: profile.name, photo: photoDataUrl(profile.photo), permissionId: profile.permissionId };
		const kept = state.account;
		if (kept && kept.permissionId !== person.permissionId) {
			// Ruling 10: a different account asks first. The token stays in the context, unused, until the answer.
			set({ phase: 'mismatch', other: person, error: null });
			return;
		}
		const account: StoredAccount = { v: 1, name: person.name, photo: person.photo, permissionId: person.permissionId, connectedAt: kept?.connectedAt ?? deps.now() };
		deps.write(account);
		armExpiry(status);
		set({ phase: 'connected', account, other: null, error: null });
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

	return {
		get: () => state,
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
		 * the Library. Renews only when an account is kept here and this tab has no valid token. `quiet`
		 * (opening the Library) never loads Google's script on the click, so it never opens a window late.
		 */
		renew(opts: { quiet?: boolean } = {}) {
			if (state.phase !== 'paused' || !state.account) return Promise.resolve();
			if (opts.quiet && !deps.gis.ready()) {
				this.preload();
				return Promise.resolve();
			}
			return ask('');
		},
		/** Mismatch: use the account Google just signed in, in place of the one kept here. */
		async switchToOther() {
			const other = state.other;
			if (state.phase !== 'mismatch' || !other) return;
			const status = await deps.context.status();
			const account: StoredAccount = { v: 1, name: other.name, photo: other.photo, permissionId: other.permissionId, connectedAt: deps.now() };
			deps.write(account);
			armExpiry(status);
			set({ phase: status.valid ? 'connected' : 'paused', account, other: null, error: null });
		},
		/** Mismatch: keep the account kept here; the other account's token is revoked and forgotten. */
		async keepMine() {
			if (state.phase !== 'mismatch') return;
			++generation;
			set({ phase: 'paused', other: null });
			await deps.context.signOut();
		},
		/**
		 * Disconnect (design §9.2): revoke the token at Google, forget it, and delete the name and photo kept
		 * here. Local files stay; "Remove this device's data" is a separate action.
		 */
		async disconnect() {
			++generation;
			if (expiry !== null) deps.clearTimer(expiry);
			expiry = null;
			deps.clear();
			set({ phase: 'disconnected', account: null, other: null, error: null });
			await deps.context.signOut();
		},
		/** A Drive call answered 401 (slice 6): the token is gone; renew on the next storage click. */
		lost() {
			if (state.phase === 'connected') set({ phase: 'paused' });
		},
		/** Another tab connected, switched or disconnected: follow it. A disconnect there drops this tab's token too. */
		storageChanged() {
			const now = deps.read();
			if (!now) {
				if (state.account) {
					++generation;
					set({ phase: 'disconnected', account: null, other: null, error: null });
					void deps.context.signOut();
				}
				return;
			}
			if (state.account && now.permissionId !== state.account.permissionId) {
				// Another tab switched accounts: this tab's token is for the old one, so it is dropped.
				++generation;
				set({ phase: 'paused', account: now, other: null });
				void deps.context.drop();
				return;
			}
			set({ account: now, phase: state.phase === 'disconnected' ? 'paused' : state.phase });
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
	}
	shared = a;
	return a;
}
