/**
 * The token context's message API (design §9.2 of
 * engineering/decisions/2026-11-22-local-first-drive-storage.md). The page and the token worker speak
 * only these messages. There is deliberately no message that returns the access token: once the page
 * hands it over (`adopt`), it never comes back out of the worker.
 */

/** The one scope Lattice asks for (design §5, ruling 2). */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

/**
 * What about.get tells us about the signed-in person, cleaned. The email is read only to become Google's
 * `login_hint` on the next sign-in (ruling 14, amended 2026-12-11): it stays in this browser and is never shown
 * or exported.
 */
export type DriveProfile = {
	/** Drive's `user.displayName`, trimmed and capped; '' when Google gives none. */
	name: string;
	/** Drive's `user.permissionId`: the account's stable id, compared on every new token (§6.3, Account). */
	permissionId: string;
	/** Drive's `user.emailAddress`, checked (`cleanHint`), or null: the GIS `login_hint` and nothing else. */
	hint: string | null;
	/** The photo's bytes, fetched once without the token, or null when there is none or it failed. */
	photo: { type: string; bytes: ArrayBuffer } | null;
};

/** `account`: the permission id the token belongs to, once about.get has read it. `matches`: Drive work is allowed (ruling 10). */
export type TokenStatus = { valid: boolean; expiresAt: number | null; account: string | null; matches: boolean };

export type Request =
	| { id: number; op: 'adopt'; token: string; expiresIn: number; scope: string; expect: string | null }
	| { id: number; op: 'confirm'; permissionId: string }
	| { id: number; op: 'discard'; token: string }
	| { id: number; op: 'status' }
	| { id: number; op: 'profile'; photo: boolean }
	| { id: number; op: 'signout' }
	| { id: number; op: 'drop' }
	/** One Drive call for sync (slice 6). The worker adds the token; the reply carries status, the headers sync reads and the body. */
	| { id: number; op: 'drive'; path: string; method: string; headers: [string, string][]; body: ArrayBuffer | string | null };

export type Op = Request['op'];

/** The headers a Drive reply hands back to the page: what sync reads, and nothing that could carry the token. */
export const DRIVE_REPLY_HEADERS = ['content-type', 'retry-after', 'location', 'range'] as const;

/** A Drive reply, carried across the worker boundary. */
export type DriveReply = { status: number; headers: [string, string][]; body: ArrayBuffer };

/** Why a call failed. `expired` and `revoked` mean "renew on the next storage click". */
export type TokenErrorCode = 'no-token' | 'expired' | 'revoked' | 'scope' | 'mismatch' | 'context' | 'network' | 'http' | 'bad-request';

export type Response = { id: number; ok: true; value: unknown } | { id: number; ok: false; code: TokenErrorCode; message: string };

export class TokenError extends Error {
	constructor(
		readonly code: TokenErrorCode,
		message: string,
	) {
		super(message);
		this.name = 'TokenError';
	}
}
