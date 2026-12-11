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
import { DRIVE_FILE_SCOPE, type DriveProfile, TokenError, type TokenStatus } from './protocol';

export const DRIVE_API = 'https://www.googleapis.com';
export const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

/** Renew this long before Google's stated expiry, so a call never leaves with a token about to lapse. */
export const EXPIRY_MARGIN_MS = 60_000;
/** A photo larger than this is not kept: the chip falls back to initials. */
export const PHOTO_MAX_BYTES = 64 * 1024;
/** The size the chip draws at 2x: Google's photo URLs take a `=s<px>` suffix. */
const PHOTO_PX = 96;
const NAME_MAX = 80;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Google's user-content host and its numbered siblings (lh3, lh4, …). Nothing else is fetched as a photo. */
const PHOTO_HOST = /^lh\d+\.googleusercontent\.com$/;

/** A person's display name as the Studio shows it: no control characters, collapsed spaces, capped. */
export function cleanName(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point.
	const s = raw.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
	return Array.from(s).slice(0, NAME_MAX).join('');
}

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
	constructor(
		private readonly fetch: Fetch,
		private readonly now: () => number = Date.now,
	) {}

	/** Takes the token Google Identity Services gave the page. Refuses one without `drive.file`. */
	adopt(token: unknown, expiresIn: unknown, scope: unknown): TokenStatus {
		if (typeof token !== 'string' || !token || typeof expiresIn !== 'number' || !(expiresIn > 0)) throw new TokenError('bad-request', 'adopt: a token and a positive expires_in are required');
		// Google's granular consent lets a person untick a scope; without drive.file the token is useless here.
		if (typeof scope !== 'string' || !scope.split(' ').includes(DRIVE_FILE_SCOPE)) throw new TokenError('scope', 'Google did not grant access to Lattice’s Drive files');
		this.token = token;
		this.everHad = true;
		this.expiresAt = this.now() + expiresIn * 1000 - EXPIRY_MARGIN_MS;
		return this.status();
	}

	status(): TokenStatus {
		return { valid: this.validToken() !== null, expiresAt: this.token ? this.expiresAt : null };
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

	/** A Drive v3 call. `path` is under https://www.googleapis.com; the token goes nowhere else. */
	async drive(path: string, init: RequestInit = {}): Promise<Response> {
		if (!path.startsWith('/drive/v3/') && !path.startsWith('/upload/drive/v3/')) throw new TokenError('bad-request', `not a Drive path: ${path}`);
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

	/** Name, permission id and photo, from about.get under drive.file alone (ruling 14). */
	async profile(): Promise<DriveProfile> {
		const res = await this.drive('/drive/v3/about?fields=user(displayName%2CphotoLink%2CpermissionId)');
		if (!res.ok) throw new TokenError('http', `about.get answered ${res.status}`);
		const body = (await res.json()) as { user?: { displayName?: unknown; photoLink?: unknown; permissionId?: unknown } };
		const user = body.user ?? {};
		if (typeof user.permissionId !== 'string' || !user.permissionId) throw new TokenError('http', 'about.get gave no permissionId');
		return { name: cleanName(user.displayName), permissionId: user.permissionId, photo: await this.photo(user.photoLink) };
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

	drop(): void {
		this.token = null;
		this.expiresAt = null;
	}
}
