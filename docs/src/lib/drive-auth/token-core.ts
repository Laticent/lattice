/**
 * What the token worker does, without the worker: a class over an injected `fetch` and clock, so the
 * unit suite drives it against the fake Drive server (`../vault/fake-drive.test-helper.ts`) and the
 * worker (`token.worker.ts`) is only its message loop.
 *
 * The rules (design §4.2 and §9.2 of engineering/decisions/2026-11-22-local-first-drive-storage.md):
 * - The access token lives here, in memory, for at most its lifetime. Nothing here writes storage.
 * - `getAccessToken()` is the seam the broker (slice 9) replaces: today it returns the token Google
 *   Identity Services handed the page, or fails `expired`, and the page renews on a storage click.
 * - A 401 from Drive drops the token (`revoked`): the person revoked access, or it expired early.
 * - The token is sent to Google's API hosts only. The photo is fetched without it.
 */
import { cleanHint, cleanName } from './account-store';
import { DRIVE_FILE_SCOPE, type DriveProfile, TokenError, type TokenStatus } from './protocol';

export const DRIVE_API = 'https://www.googleapis.com';
export const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

/** Renew this long before Google's stated expiry, so a call never leaves with a token about to lapse. */
export const EXPIRY_MARGIN_MS = 60_000;
/** A photo larger than this is not kept: the chip falls back to initials. */
export const PHOTO_MAX_BYTES = 64 * 1024;
/** The size the chip draws at 2x: Google's photo URLs take a `=s<px>` suffix. */
const PHOTO_PX = 96;

const ABOUT = /^\/drive\/v3\/about\?/;
/** The HTTP methods sync uses. */
const DRIVE_METHODS = new Set(['GET', 'POST', 'PATCH']);
/** The Drive operations sync uses: files, changes and revisions, plus uploads. Nothing else gets the token. */
const DRIVE_OPS = /^\/(?:upload\/)?drive\/v3\/(?:files(?:\/generateIds|\/[\w-]+(?:\/revisions(?:\/[\w-]+)?)?)?|changes(?:\/startPageToken)?)(?:\?|$)/;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Google's user-content host and its numbered siblings (lh3, lh4, …). Nothing else is fetched as a photo. */
const PHOTO_HOST = /^lh\d+\.googleusercontent\.com$/;

/** The URL to fetch for a photo link, sized for the chip, or null when it is not Google's photo host. */
export function photoUrl(link: unknown): string | null {
	if (typeof link !== 'string' || !link) return null;
	let u: URL;
	try {
		u = new URL(link);
	} catch {
		return null;
	}
	if (u.protocol !== 'https:' || !PHOTO_HOST.test(u.hostname) || u.username || u.password || u.port) return null;
	// `…=s64` or `…=s64-c`: ask for the size the chip draws. A link without the suffix is used as given.
	u.pathname = u.pathname.replace(/=s\d+(-c)?$/, `=s${PHOTO_PX}-c`);
	return u.toString();
}

export class TokenCore {
	private token: string | null = null;
	private expiresAt: number | null = null;
	/** Whether this context ever held a token, so a lapsed one reads `expired`, not `no-token`. */
	private everHad = false;
	/**
	 * Ruling 10, held HERE and not only in the page: the account this context may work for (`expect`), and
	 * the one the token belongs to (`actual`, from about.get). Until they match, every Drive call but
	 * about.get is refused (`mismatch`), so no caller can upload to a different account by skipping the
	 * page's phase. `expect` null means a first connect: the token's own account is the one.
	 */
	private expected: string | null = null;
	private actual: string | null = null;
	constructor(
		private readonly fetch: Fetch,
		private readonly now: () => number = Date.now,
	) {}

	/** Takes the token Google Identity Services gave the page. Refuses one without `drive.file`. */
	adopt(token: unknown, expiresIn: unknown, scope: unknown, expect: unknown = null): TokenStatus {
		if (typeof token !== 'string' || !token || typeof expiresIn !== 'number' || !(expiresIn > 0)) throw new TokenError('bad-request', 'adopt: a token and a positive expires_in are required');
		// Google's granular consent lets a person untick a scope; without drive.file the token is useless here.
		if (typeof scope !== 'string' || !scope.split(' ').includes(DRIVE_FILE_SCOPE)) throw new TokenError('scope', 'Google did not grant access to Lattice’s Drive files');
		if (expect !== null && (typeof expect !== 'string' || !expect)) throw new TokenError('bad-request', 'adopt: expect is a permission id or null');
		this.token = token;
		this.everHad = true;
		this.expected = expect;
		this.actual = null;
		this.expiresAt = this.now() + expiresIn * 1000 - EXPIRY_MARGIN_MS;
		return this.status();
	}

	status(): TokenStatus {
		const valid = this.validToken() !== null;
		return { valid, expiresAt: this.token ? this.expiresAt : null, account: valid ? this.actual : null, matches: valid && this.authorized() };
	}

	private authorized(): boolean {
		return this.actual !== null && (this.expected === null || this.expected === this.actual);
	}

	/** Mismatch answered "use this account" (ruling 10): the token's own account becomes the expected one. */
	confirm(permissionId: unknown): TokenStatus {
		if (typeof permissionId !== 'string' || permissionId !== this.actual) throw new TokenError('mismatch', 'confirm: that is not the account this sign-in belongs to');
		this.expected = permissionId;
		return this.status();
	}

	private validToken(): string | null {
		if (!this.token || this.expiresAt === null) return null;
		if (this.now() >= this.expiresAt) {
			this.drop();
			return null;
		}
		return this.token;
	}

	/**
	 * THE SEAM (design §4.2): every Drive call gets its token here and nowhere else. Slice 9's broker
	 * replaces this body with a call to `auth.lattice.style/token`; no caller changes.
	 */
	async getAccessToken(): Promise<string> {
		const t = this.validToken();
		if (t) return t;
		throw new TokenError(this.everHad ? 'expired' : 'no-token', this.everHad ? 'The Google sign-in expired' : 'Not connected to Google Drive');
	}

	/**
	 * A Drive v3 call. `path` is under https://www.googleapis.com; the token goes nowhere else. Only the
	 * operations sync needs pass (`DRIVE_OPS`): never `permissions` (sharing), `drives` or anything that
	 * reaches beyond the files Lattice keeps. Anything but about.get waits for the right account.
	 */
	async drive(path: string, init: RequestInit = {}): Promise<Response> {
		const about = ABOUT.test(path);
		if (!about && !DRIVE_OPS.test(path)) throw new TokenError('bad-request', `not a Drive operation Lattice uses: ${path.split('?')[0]}`);
		// Sync reads (GET), creates (POST) and updates or trashes (PATCH). Never DELETE: that skips Drive's 30-day trash (§6.3).
		const method = (init.method ?? 'GET').toUpperCase();
		if (!DRIVE_METHODS.has(method)) throw new TokenError('bad-request', `not a Drive method Lattice uses: ${method}`);
		if (!about && this.validToken() && !this.authorized()) throw new TokenError('mismatch', 'This sign-in is for a different Google account');
		const token = await this.getAccessToken();
		const headers = new Headers(init.headers);
		headers.set('Authorization', `Bearer ${token}`);
		let res: Response;
		try {
			res = await this.fetch(DRIVE_API + path, { ...init, headers, credentials: 'omit', referrerPolicy: 'no-referrer' });
		} catch (err) {
			throw new TokenError('network', (err as Error)?.message ?? 'network error');
		}
		if (res.status === 401) {
			// Revoked from the Google account page, or expired before its stated time: renew on the next storage click.
			if (this.token === token) this.drop();
			throw new TokenError('revoked', 'Google refused the sign-in');
		}
		return res;
	}

	/**
	 * Name, permission id, the email for Google's login hint and, with `photo`, the photo, from about.get under
	 * drive.file alone (ruling 14, amended 2026-12-11). The photo is fetched on connect and on a switch of
	 * account, not on every renewal.
	 */
	async profile({ photo = true }: { photo?: boolean } = {}): Promise<DriveProfile> {
		const res = await this.drive('/drive/v3/about?fields=user(displayName%2CphotoLink%2CpermissionId%2CemailAddress)');
		if (!res.ok) throw new TokenError('http', `about.get answered ${res.status}`);
		const body = (await res.json()) as { user?: { displayName?: unknown; photoLink?: unknown; permissionId?: unknown; emailAddress?: unknown } };
		const user = body.user ?? {};
		if (typeof user.permissionId !== 'string' || !user.permissionId) throw new TokenError('http', 'about.get gave no permissionId');
		this.actual = user.permissionId;
		return { name: cleanName(user.displayName), permissionId: user.permissionId, hint: cleanHint(user.emailAddress), photo: photo ? await this.photo(user.photoLink) : null };
	}

	/** The photo's bytes, fetched once, WITHOUT the token. Any failure means initials, never an error. */
	private async photo(link: unknown): Promise<DriveProfile['photo']> {
		const url = photoUrl(link);
		if (!url) return null;
		try {
			const res = await this.fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
			const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
			if (!res.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) return null;
			const declared = Number(res.headers.get('content-length') ?? 0);
			if (declared > PHOTO_MAX_BYTES) return null;
			const bytes = await res.arrayBuffer();
			return bytes.byteLength > 0 && bytes.byteLength <= PHOTO_MAX_BYTES ? { type, bytes } : null;
		} catch {
			return null;
		}
	}

	/**
	 * Sign-out (design §9.2): revoke the token at Google, then forget it. The token is forgotten even when
	 * the revoke fails (offline): the person asked to sign out, and an hour from now it lapses anyway.
	 * Returns whether Google confirmed the revoke.
	 */
	async signOut(): Promise<boolean> {
		const token = this.token;
		this.drop();
		if (!token) return true;
		return this.revoke(token);
	}

	private async revoke(token: string): Promise<boolean> {
		try {
			const res = await this.fetch(REVOKE_URL, {
				method: 'POST',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({ token }).toString(),
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
			});
			// 400 `invalid_token`: already revoked or expired, which is what sign-out wanted.
			return res.ok || res.status === 400;
		} catch {
			return false;
		}
	}

	/**
	 * Revokes a token this context never adopted: Google's reply to a request the page no longer wants (it
	 * landed after Disconnect, or after a newer request). Revoked, not just ignored, so it cannot outlive
	 * the person's Disconnect for the rest of its hour.
	 */
	async discard(token: unknown): Promise<boolean> {
		if (typeof token !== 'string' || !token || token === this.token) return false;
		return this.revoke(token);
	}

	drop(): void {
		this.token = null;
		this.expiresAt = null;
		this.expected = null;
		this.actual = null;
	}
}
