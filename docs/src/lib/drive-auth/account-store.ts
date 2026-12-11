/**
 * What the Studio keeps about a connected Google account, in this browser only (ruling 14): the display
 * name, a small copy of the photo, and the permission id that tells one account from another (§6.3,
 * Account). No email, no token, no server. Disconnect deletes it.
 *
 * This module has no imports, so eager code (the Live lobby's default name) can read the name without
 * loading anything from the sign-in path.
 */

export const ACCOUNT_KEY = 'lattice:drive-account';
/** The Drive flag: the Library shows Connect only when this is `on` (design §10, slices 5 and 6). */
export const DRIVE_FLAG_KEY = 'lattice:drive';

export type StoredAccount = {
	v: 1;
	/** Drive's displayName, cleaned (`token-core.ts` `cleanName`); may be ''. */
	name: string;
	/** A `data:` URL of the photo, at most 64 KB of image, or null for initials. */
	photo: string | null;
	permissionId: string;
	connectedAt: number;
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

/** Reads and checks the stored account. Anything malformed reads as no account. */
export function parseAccount(raw: string | null): StoredAccount | null {
	if (!raw) return null;
	let o: unknown;
	try {
		o = JSON.parse(raw);
	} catch {
		return null;
	}
	const a = o as Partial<StoredAccount>;
	if (a?.v !== 1 || typeof a.name !== 'string' || a.name.length > 200 || typeof a.permissionId !== 'string' || !a.permissionId || a.permissionId.length > 200 || typeof a.connectedAt !== 'number') return null;
	const photo = typeof a.photo === 'string' && a.photo.length <= PHOTO_URL_MAX && PHOTO_DATA_URL.test(a.photo) ? a.photo : null;
	return { v: 1, name: a.name, photo, permissionId: a.permissionId, connectedAt: a.connectedAt };
}

export function readAccount(): StoredAccount | null {
	try {
		return parseAccount(storage()?.getItem(ACCOUNT_KEY) ?? null);
	} catch {
		return null;
	}
}

export function writeAccount(a: StoredAccount): void {
	try {
		storage()?.setItem(ACCOUNT_KEY, JSON.stringify(a));
	} catch {
		// A full or refused localStorage: the chip still shows this tab's account; the next tab asks again.
	}
}

export function clearAccount(): void {
	try {
		storage()?.removeItem(ACCOUNT_KEY);
	} catch {}
}

/** The connected person's name, for default names (the Live lobby); '' with the flag off or no account. */
export function accountName(): string {
	return driveFlagOn() ? (readAccount()?.name ?? '') : '';
}
