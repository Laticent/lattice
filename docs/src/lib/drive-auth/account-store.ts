/**
 * What the Studio keeps about a connected Google account, in this browser only (ruling 14, amended
 * 2026-12-11): the display name, a small copy of the photo, the permission id that tells one account from
 * another (§6.3, Account), the email Google's next sign-in gets as its `login_hint` (never shown, never
 * exported), and when the sign-in was last used. No token, no server. Disconnect deletes it, and so does
 * 7 days without use (`FORGET_AFTER_MS`).
 *
 * This module has no imports, so it stays small for the Library's chunk.
 */

export const ACCOUNT_KEY = 'lattice:drive-account';
/** The photo, apart from the identity record: a full storage that refuses the photo must not lose the account. */
export const PHOTO_KEY = 'lattice:drive-photo';
/** The Drive flag: the Library shows Connect only when this is `on` (design §10, slices 5 and 6). */
export const DRIVE_FLAG_KEY = 'lattice:drive';
/** A sign-in unused this long is forgotten: the account record, its hint and its photo (the quiet pause, 2026-12-11). */
export const FORGET_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export type StoredAccount = {
	v: 1;
	/** Drive's displayName, cleaned (`token-core.ts` `cleanName`); may be ''. */
	name: string;
	/** A `data:` URL of the photo, at most 64 KB of image, or null for initials. Kept under `PHOTO_KEY`. */
	photo: string | null;
	permissionId: string;
	/** The account's email, used only as Google's `login_hint`; null sends Google's chooser. */
	hint: string | null;
	connectedAt: number;
	/** The last successful sign-in or renewal. A record written before this field reads `connectedAt`. */
	usedAt: number;
};

const PHOTO_DATA_URL = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const PHOTO_URL_MAX = 90_000; // 64 KB of bytes is about 87,400 characters of base64, plus the prefix.

const storage = (): Storage | null => {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
};

export function driveFlagOn(): boolean {
	try {
		return storage()?.getItem(DRIVE_FLAG_KEY) === 'on';
	} catch {
		return false;
	}
}

const NAME_MAX = 80;

/**
 * A person's display name as the Studio shows it: no control, format, private-use or blank-looking
 * characters (a name of Hangul fillers looks empty), collapsed spaces, at most 80 characters, cut on
 * a whole character. Run on the way in from Google and again on every read from storage.
 */
export function cleanName(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	const s = raw
		.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u115F\u1160\u3164\uFFA0\u2800\u180E]/gu, '')
		.replace(/\p{M}{3,}/gu, (m) => m.slice(0, 2))
		.replace(/\s+/g, ' ')
		.trim();
	return Array.from(s).slice(0, NAME_MAX).join('').trim();
}

const HINT_MAX = 254;

/** An email fit to be a `login_hint`: one `@`, no spaces, quotes or angle brackets, at most 254 characters. Else null. */
export function cleanHint(raw: unknown): string | null {
	if (typeof raw !== 'string' || raw.length > HINT_MAX) return null;
	return /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/.test(raw) ? raw : null;
}

/** Whether a kept sign-in has gone unused past `FORGET_AFTER_MS` at `now`. */
export function stale(a: StoredAccount, now: number): boolean {
	return now - a.usedAt >= FORGET_AFTER_MS;
}

/** Reads and checks the stored account. Anything malformed reads as no account. */
export function parseAccount(raw: string | null, rawPhoto: string | null = null): StoredAccount | null {
	if (!raw) return null;
	let o: unknown;
	try {
		o = JSON.parse(raw);
	} catch {
		return null;
	}
	const a = o as Partial<StoredAccount>;
	if (a?.v !== 1 || typeof a.name !== 'string' || a.name.length > 200 || typeof a.permissionId !== 'string' || !a.permissionId || a.permissionId.length > 200 || typeof a.connectedAt !== 'number') return null;
	const p = rawPhoto ?? (typeof a.photo === 'string' ? a.photo : null);
	const photo = typeof p === 'string' && p.length <= PHOTO_URL_MAX && PHOTO_DATA_URL.test(p) ? p : null;
	const usedAt = typeof a.usedAt === 'number' && Number.isFinite(a.usedAt) ? a.usedAt : a.connectedAt;
	return { v: 1, name: cleanName(a.name), photo, permissionId: a.permissionId, hint: cleanHint(a.hint), connectedAt: a.connectedAt, usedAt };
}

export function readAccount(): StoredAccount | null {
	try {
		const st = storage();
		return parseAccount(st?.getItem(ACCOUNT_KEY) ?? null, st?.getItem(PHOTO_KEY) ?? null);
	} catch {
		return null;
	}
}

export function writeAccount(a: StoredAccount): void {
	const st = storage();
	try {
		// The identity record first, small, without the photo.
		st?.setItem(ACCOUNT_KEY, JSON.stringify({ v: 1, name: a.name, permissionId: a.permissionId, hint: a.hint, connectedAt: a.connectedAt, usedAt: a.usedAt }));
	} catch {
		// A full or refused localStorage: the chip still shows this tab's account; the next tab asks again.
		return;
	}
	try {
		if (a.photo) st?.setItem(PHOTO_KEY, a.photo);
		else st?.removeItem(PHOTO_KEY);
	} catch {
		// No room for the photo: initials, and the account stays.
	}
}

export function clearAccount(): void {
	try {
		storage()?.removeItem(ACCOUNT_KEY);
		storage()?.removeItem(PHOTO_KEY);
	} catch {}
}

/** The connected person's name, for default names (the Live lobby); '' with the flag off or no account. */
export function accountName(): string {
	return driveFlagOn() ? (readAccount()?.name ?? '') : '';
}
