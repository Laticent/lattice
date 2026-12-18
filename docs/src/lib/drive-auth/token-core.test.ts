// @vitest-environment node
/**
 * The token context's core against the fake Drive server (design §9.2, slice 5): it holds the token, makes the
 * Drive calls, reads the name and photo from about.get under drive.file alone (ruling 14), sends the token to
 * Google's API host and nowhere else, and forgets it on expiry, on a 401 and on sign-out. The worker that wraps
 * it runs in real browsers in docs/e2e/drive-auth.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import { fakeDrive } from '../vault/fake-drive.test-helper';
import { cleanName } from './account-store';
import { DRIVE_FILE_SCOPE, TokenError } from './protocol';
import { EXPIRY_MARGIN_MS, PHOTO_MAX_BYTES, photoUrl, REVOKE_URL, TokenCore } from './token-core';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const PHOTO = 'https://lh3.googleusercontent.com/a/abc=s64';

type Seen = { url: string; auth: string | null };

/** One device on the fake Drive, plus Google's revoke endpoint and photo host, recording every request. */
function setup(opts: { photo?: (url: string) => Response } = {}) {
	const drive = fakeDrive();
	const dev = drive.device('a');
	const seen: Seen[] = [];
	const fetch = async (input: string, init?: RequestInit) => {
		const auth = new Headers(init?.headers).get('authorization');
		seen.push({ url: input, auth });
		if (input === REVOKE_URL) {
			const token = new URLSearchParams(String(init?.body)).get('token') ?? '';
			drive.revoke(token);
			return new Response('', { status: 200 });
		}
		if (input.startsWith('https://lh3.googleusercontent.com/')) return opts.photo?.(input) ?? new Response(PNG, { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(PNG.length) } });
		return dev.fetch(input, init);
	};
	const core = new TokenCore(fetch, () => drive.now());
	return { drive, dev, core, seen };
}

const code = async (p: Promise<unknown>) => {
	try {
		await p;
	} catch (e) {
		return (e as TokenError).code;
	}
	return 'resolved';
};

describe('TokenCore', () => {
	it('reads name, permission id and photo from about.get, with no scope beyond drive.file', async () => {
		const { drive, core, seen } = setup();
		drive.setProfile('me', { displayName: 'Ada Lovelace', photoLink: PHOTO });
		core.adopt(drive.token(), 3599, DRIVE_FILE_SCOPE);
		const p = await core.profile();
		expect(p.name).toBe('Ada Lovelace');
		expect(p.permissionId).toBe(drive.permissionId('me'));
		expect(new Uint8Array(p.photo?.bytes ?? new ArrayBuffer(0))).toEqual(PNG);
		expect(p.photo?.type).toBe('image/png');
		// about.get asks for exactly these fields; the email is only Google's login hint (ruling 14, amended).
		const about = seen.find((s) => s.url.includes('/drive/v3/about'));
		expect(decodeURIComponent(about?.url ?? '')).toContain('fields=user(displayName,photoLink,permissionId,emailAddress)');
		expect(p.hint).toBe('me@example.test');
		// The photo is sized for the chip and fetched WITHOUT the token.
		const photo = seen.find((s) => s.url.startsWith('https://lh3.'));
		expect(photo?.url).toBe('https://lh3.googleusercontent.com/a/abc=s96-c');
		expect(photo?.auth).toBeNull();
	});

	it('sends the token in a header to www.googleapis.com only, and in the revoke body to Google’s revoke endpoint', async () => {
		const { drive, core, seen } = setup();
		drive.setProfile('me', { photoLink: PHOTO });
		const token = drive.token();
		core.adopt(token, 3599, DRIVE_FILE_SCOPE);
		await core.profile();
		await core.signOut();
		for (const s of seen) {
			const host = new URL(s.url).host;
			if (s.auth) expect(host).toBe('www.googleapis.com');
			expect(s.url, 'never in a URL').not.toContain(token);
		}
		// Every host this context reached is Google's.
		expect(new Set(seen.map((x) => new URL(x.url).host))).toEqual(new Set(['www.googleapis.com', 'lh3.googleusercontent.com', 'oauth2.googleapis.com']));
		// The revoke carries the token in its body, to Google's revoke endpoint, as Google documents.
		expect(seen.some((s) => s.url === REVOKE_URL)).toBe(true);
	});

	it('a person with no photo gets initials, and Drive omitting displayName gives an empty name', async () => {
		const { drive, core } = setup();
		drive.setProfile('me', { displayName: '' });
		core.adopt(drive.token(), 3599, DRIVE_FILE_SCOPE);
		const p = await core.profile();
		expect(p.photo).toBeNull();
		expect(p.name).toBe('');
	});

	it('a photo that is too big, not an image, or fails is dropped, never an error', async () => {
		for (const res of [
			() => new Response(new Uint8Array(PHOTO_MAX_BYTES + 1), { headers: { 'content-type': 'image/png' } }),
			() => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
			() => new Response(PNG, { status: 404, headers: { 'content-type': 'image/png' } }),
			() => {
				throw new TypeError('Failed to fetch');
			},
		]) {
			const { drive, core } = setup({ photo: res });
			drive.setProfile('me', { photoLink: PHOTO });
			core.adopt(drive.token(), 3599, DRIVE_FILE_SCOPE);
			const p = await core.profile();
			expect(p.photo).toBeNull();
			expect(p.permissionId).toBe(drive.permissionId('me'));
		}
	});

	it('refuses a token without drive.file, and a malformed adopt', () => {
		const { drive, core } = setup();
		expect(() => core.adopt(drive.token(), 3599, 'openid profile')).toThrow(TokenError);
		expect(() => core.adopt('', 3599, DRIVE_FILE_SCOPE)).toThrow(/positive/);
		expect(() => core.adopt(drive.token(), Number.NaN, DRIVE_FILE_SCOPE)).toThrow(/positive/);
		expect(core.status().valid).toBe(false);
	});

	it('refuses DELETE: sync trashes, and a page script cannot skip Drive’s 30-day trash through the worker', async () => {
		const { drive, dev, core } = setup();
		core.adopt(drive.token(), 3599, DRIVE_FILE_SCOPE);
		await core.profile({ photo: false });
		const id = drive.web().create({ name: 'x.md', data: 'x' });
		drive.web().grant(id);
		expect(await code(core.drive(`/drive/v3/files/${id}`, { method: 'DELETE' }))).toBe('bad-request');
		expect(await code(core.drive(`/drive/v3/files/${id}`, { method: 'PUT' }))).toBe('bad-request');
		expect(drive.files().some((f) => f.id === id && !f.trashed)).toBe(true);
		expect(drive.calls.filter((c) => c.device === dev.name && c.method === 'DELETE')).toHaveLength(0);
		expect((await core.drive(`/drive/v3/files/${id}?fields=id`)).status).toBe(200);
	});

	it('forgets the token at its expiry, less the margin, and says expired rather than not connected', async () => {
		const { drive, core } = setup();
		expect(await code(core.getAccessToken())).toBe('no-token');
		core.adopt(drive.token('me', 3_600_000), 3600, DRIVE_FILE_SCOPE);
		drive.advance(3_600_000 - EXPIRY_MARGIN_MS - 1);
		expect(core.status().valid).toBe(true);
		drive.advance(1);
		expect(core.status()).toEqual({ valid: false, expiresAt: null, account: null, matches: false });
		expect(await code(core.profile())).toBe('expired');
	});

	it('a 401 (revoked at Google) drops the token and reads revoked', async () => {
		const { drive, core } = setup();
		const token = drive.token();
		core.adopt(token, 3599, DRIVE_FILE_SCOPE);
		drive.revoke(token);
		expect(await code(core.profile())).toBe('revoked');
		expect(core.status().valid).toBe(false);
	});

	it('offline is a network error, and keeps the token', async () => {
		const { drive, dev, core } = setup();
		core.adopt(drive.token(), 3599, DRIVE_FILE_SCOPE);
		dev.offline = true;
		expect(await code(core.profile())).toBe('network');
		expect(core.status().valid).toBe(true);
	});

	it('sign-out revokes at Google and forgets, and forgets even when the revoke cannot reach Google', async () => {
		const { drive, core } = setup();
		const token = drive.token();
		core.adopt(token, 3599, DRIVE_FILE_SCOPE);
		expect(await core.signOut()).toBe(true);
		expect(core.status().valid).toBe(false);
		// The fake now refuses that token: it was revoked, not just forgotten.
		const again = new TokenCore((u, i) => drive.device('b').fetch(u, i), () => drive.now());
		again.adopt(token, 3599, DRIVE_FILE_SCOPE);
		expect(await code(again.profile())).toBe('revoked');

		const offline = new TokenCore(async () => {
			throw new TypeError('Failed to fetch');
		});
		offline.adopt('t', 3599, DRIVE_FILE_SCOPE);
		expect(await offline.signOut()).toBe(false);
		expect(offline.status().valid).toBe(false);
	});

	it('passes only the Drive operations sync uses: never sharing, shared drives or anything outside Drive', async () => {
		const { drive, core } = setup();
		core.adopt(drive.token(), 3599, DRIVE_FILE_SCOPE);
		await core.profile({ photo: false });
		for (const bad of ['/oauth2/v3/userinfo', '//evil.example/drive/v3/about', '/drive/v3/files/abc/permissions', '/drive/v3/permissions', '/drive/v3/drives', '/drive/v3/files/abc/copy', '/drive/v3/files/abc/export?mimeType=x', '/drive/v3/about/../files/x/permissions']) {
			expect(await code(core.drive(bad)), bad).toBe('bad-request');
		}
		for (const ok of ['/drive/v3/files?q=x', '/drive/v3/files/abc?fields=id', '/drive/v3/files/abc/revisions', '/drive/v3/files/abc/revisions/r1?alt=media', '/drive/v3/files/generateIds?count=2', '/drive/v3/changes?pageToken=1', '/drive/v3/changes/startPageToken', '/upload/drive/v3/files?uploadType=multipart']) {
			expect(await code(core.drive(ok)), ok).not.toBe('bad-request');
		}
	});

	it('ruling 10 in the worker: a token for another account gets about.get and nothing else until confirmed', async () => {
		const { drive, core } = setup();
		const me = drive.permissionId('me');
		core.adopt(drive.token('other'), 3599, DRIVE_FILE_SCOPE, me);
		// Before about.get, and after it shows another account: every other call is refused.
		expect(await code(core.drive('/drive/v3/files?q=x'))).toBe('mismatch');
		const p = await core.profile({ photo: false });
		expect(p.permissionId).toBe(drive.permissionId('other'));
		expect(core.status()).toMatchObject({ valid: true, account: p.permissionId, matches: false });
		expect(await code(core.drive('/drive/v3/files?q=x'))).toBe('mismatch');
		expect(() => core.confirm(me)).toThrow(TokenError);
		core.confirm(p.permissionId);
		expect(core.status().matches).toBe(true);
		expect(await code(core.drive('/drive/v3/files?q=x'))).toBe('resolved');
		// The expected account itself matches at once after about.get.
		core.adopt(drive.token('me'), 3599, DRIVE_FILE_SCOPE, me);
		await core.profile({ photo: false });
		expect(core.status().matches).toBe(true);
	});

	it('the photo is fetched only when asked for', async () => {
		const { drive, core, seen } = setup();
		drive.setProfile('me', { photoLink: PHOTO });
		core.adopt(drive.token(), 3599, DRIVE_FILE_SCOPE);
		expect((await core.profile({ photo: false })).photo).toBeNull();
		expect(seen.some((s) => s.url.startsWith('https://lh3.'))).toBe(false);
	});

	it('discard revokes a token it never adopted, and leaves its own alone', async () => {
		const { drive, core } = setup();
		const mine = drive.token();
		const late = drive.token();
		core.adopt(mine, 3599, DRIVE_FILE_SCOPE);
		expect(await core.discard(late)).toBe(true);
		const probe = new TokenCore((u, i) => drive.device('b').fetch(u, i), () => drive.now());
		probe.adopt(late, 3599, DRIVE_FILE_SCOPE);
		expect(await code(probe.profile())).toBe('revoked');
		expect(await core.discard(mine)).toBe(false);
		expect((await core.profile({ photo: false })).permissionId).toBe(drive.permissionId('me'));
	});
});

describe('photoUrl', () => {
	it('accepts Google user-content photos only', () => {
		expect(photoUrl('https://lh3.googleusercontent.com/a/x=s64-c')).toBe('https://lh3.googleusercontent.com/a/x=s96-c');
		expect(photoUrl('https://lh5.googleusercontent.com/-abc/photo.jpg')).toBe('https://lh5.googleusercontent.com/-abc/photo.jpg');
		for (const bad of ['http://lh3.googleusercontent.com/a/x', 'https://evil.example/a.png', 'https://lh3.googleusercontent.com.evil.example/a', 'https://u:p@lh3.googleusercontent.com/a', 'https://lh3.googleusercontent.com:8443/a', 'javascript:alert(1)', '', null, 42]) {
			expect(photoUrl(bad)).toBeNull();
		}
	});
});

describe('cleanName', () => {
	it('strips control and direction characters, collapses spaces and caps the length', () => {
		expect(cleanName('  Ada\u0000 ‮Lovelace\n ')).toBe('Ada Lovelace');
		expect(cleanName('x'.repeat(200))).toHaveLength(80);
		expect(cleanName(undefined)).toBe('');
	});
});
