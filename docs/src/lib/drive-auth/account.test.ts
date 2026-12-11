// @vitest-environment node
/**
 * The account store's phases (design §4.2, rulings 9, 10 and 14): connect asks once with consent, a fresh tab
 * starts paused, only a storage click renews, a quiet renew never opens a window late, a different account asks
 * first, and disconnect revokes and deletes the name and photo. Driven over a real TokenCore on the fake Drive,
 * with a stubbed Google Identity Services and a controlled clock.
 */
import { describe, expect, it } from 'vitest';
import { fakeDrive } from '../vault/fake-drive.test-helper';
import { type AccountDeps, createDriveAccount, photoDataUrl } from './account';
import { parseAccount, type StoredAccount } from './account-store';
import type { TokenReply } from './gis';
import { DRIVE_FILE_SCOPE } from './protocol';
import { REVOKE_URL, TokenCore } from './token-core';

function setup(opts: { clientId?: string; gisReady?: boolean } = {}) {
	const drive = fakeDrive();
	const dev = drive.device('a');
	const core = new TokenCore(async (u, i) => {
		if (u === REVOKE_URL) {
			drive.revoke(new URLSearchParams(String(i?.body)).get('token') ?? '');
			return new Response('');
		}
		return dev.fetch(u, i);
	}, () => drive.now());
	let kept: string | null = null;
	const timers: { fn: () => void; at: number }[] = [];
	const requests: Array<{ prompt: string }> = [];
	let gisLoaded = opts.gisReady ?? true;
	let preloads = 0;
	/** Who Google signs in next, and how it answers. */
	const google = { account: 'me', fail: null as string | null };
	const deps: AccountDeps = {
		context: {
			adopt: async (t, e, s) => core.adopt(t, e, s),
			profile: () => core.profile(),
			signOut: () => core.signOut(),
			drop: async () => {
				core.drop();
				return core.status();
			},
			status: async () => core.status(),
		},
		gis: {
			ready: () => gisLoaded,
			preload: async () => {
				preloads++;
				gisLoaded = true;
			},
			request: async (_id, prompt): Promise<TokenReply> => {
				requests.push({ prompt });
				if (google.fail) throw google.fail;
				return { access_token: drive.token(google.account), expires_in: 3599, scope: DRIVE_FILE_SCOPE };
			},
		},
		clientId: opts.clientId ?? 'client.apps.googleusercontent.com',
		now: () => drive.now(),
		read: () => parseAccount(kept),
		write: (a: StoredAccount) => {
			kept = JSON.stringify(a);
		},
		clear: () => {
			kept = null;
		},
		setTimer: (fn, ms) => {
			const t = { fn, at: drive.now() + ms };
			timers.push(t);
			return t;
		},
		clearTimer: (t) => {
			const i = timers.indexOf(t as (typeof timers)[number]);
			if (i >= 0) timers.splice(i, 1);
		},
	};
	const advance = (ms: number) => {
		drive.advance(ms);
		for (const t of [...timers]) if (t.at <= drive.now()) {
			timers.splice(timers.indexOf(t), 1);
			t.fn();
		}
	};
	return { drive, core, deps, requests, google, advance, kept: () => kept, setKept: (v: string | null) => (kept = v), preloads: () => preloads };
}

describe('the Drive account store', () => {
	it('connect: consent, token into the context, name and photo kept, no token kept', async () => {
		const s = setup();
		s.drive.setProfile('me', { displayName: 'Ada Lovelace' });
		const a = createDriveAccount(s.deps);
		expect(a.get().phase).toBe('disconnected');
		await a.connect();
		expect(s.requests).toEqual([{ prompt: 'consent' }]);
		expect(a.get().phase).toBe('connected');
		expect(a.get().account?.name).toBe('Ada Lovelace');
		expect(s.core.status().valid).toBe(true);
		// What is kept: name, photo, permission id, time. Never the token, never an email.
		const kept = s.kept() ?? '';
		expect(Object.keys(JSON.parse(kept)).sort()).toEqual(['connectedAt', 'name', 'permissionId', 'photo', 'v']);
		expect(kept).not.toMatch(/fake-token|@/);
	});

	it('a fresh tab with an account kept starts paused, and renews only on a storage click', async () => {
		const s = setup();
		await createDriveAccount(s.deps).connect();
		const tab2 = createDriveAccount(s.deps);
		expect(tab2.get().phase).toBe('paused');
		expect(s.requests).toHaveLength(1); // nothing asked Google on load
		await tab2.renew();
		expect(s.requests.at(-1)).toEqual({ prompt: '' }); // a renewal never shows the consent screen again
		expect(tab2.get().phase).toBe('connected');
	});

	it('a quiet renewal (opening the Library) only loads Google’s script when it is not loaded', async () => {
		const s = setup({ gisReady: false });
		s.setKept(JSON.stringify({ v: 1, name: 'Ada', photo: null, permissionId: s.drive.permissionId('me'), connectedAt: 1 }));
		const a = createDriveAccount(s.deps);
		await a.renew({ quiet: true });
		expect(s.requests).toHaveLength(0);
		expect(s.preloads()).toBe(1);
		expect(a.get().phase).toBe('paused');
		// Loaded now, so the next storage click opens the window inside the click.
		await a.renew({ quiet: true });
		expect(s.requests).toHaveLength(1);
		expect(a.get().phase).toBe('connected');
	});

	it('renew does nothing when connected or disconnected', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.renew();
		expect(s.requests).toHaveLength(0);
		await a.connect();
		await a.renew();
		expect(s.requests).toHaveLength(1);
	});

	it('pauses at the token’s expiry, and on a lost token', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.connect();
		s.advance(3599 * 1000 - 60_000 - 1);
		expect(a.get().phase).toBe('connected');
		s.advance(1);
		expect(a.get().phase).toBe('paused');
		expect(a.get().account).not.toBeNull(); // the name and photo stay
		await a.renew();
		expect(a.get().phase).toBe('connected');
		a.lost();
		expect(a.get().phase).toBe('paused');
	});

	it('a different account asks first; keepMine revokes the other token, switchToOther switches', async () => {
		const s = setup();
		s.drive.setProfile('other', { displayName: 'Grace Hopper' });
		await createDriveAccount(s.deps).connect();
		const a = createDriveAccount(s.deps);
		s.google.account = 'other';
		await a.renew();
		expect(a.get().phase).toBe('mismatch');
		expect(a.get().other?.name).toBe('Grace Hopper');
		expect(a.get().account?.permissionId).toBe(s.drive.permissionId('me')); // nothing replaced yet
		await a.keepMine();
		expect(a.get().phase).toBe('paused');
		expect(s.core.status().valid).toBe(false);

		await a.renew();
		expect(a.get().phase).toBe('mismatch');
		await a.switchToOther();
		expect(a.get().phase).toBe('connected');
		expect(parseAccount(s.kept())?.name).toBe('Grace Hopper');
	});

	it('disconnect revokes at Google and deletes the name and photo', async () => {
		const s = setup();
		let issued = '';
		const request = s.deps.gis.request;
		s.deps.gis.request = async (id, p) => {
			const r = await request(id, p);
			issued = r.access_token ?? '';
			return r;
		};
		const a = createDriveAccount(s.deps);
		await a.connect();
		await a.disconnect();
		expect(a.get().phase).toBe('disconnected');
		expect(s.kept()).toBeNull();
		expect(s.core.status().valid).toBe(false);
		// Revoked at Google, not only forgotten: the same token is now refused.
		const probe = new TokenCore((u, i) => s.drive.device('probe').fetch(u, i), () => s.drive.now());
		probe.adopt(issued, 3599, DRIVE_FILE_SCOPE);
		await expect(probe.profile()).rejects.toMatchObject({ code: 'revoked' });
	});

	it('failures say what happened and leave the kept account alone', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.connect();
		a.lost();
		for (const [fail, words] of [
			['blocked', /blocked/],
			['closed', /closed/],
			['denied', /cancelled/],
			['unavailable', /could not load/],
		] as const) {
			s.google.fail = fail;
			await a.renew();
			expect(a.get().phase).toBe('paused');
			expect(a.get().error).toMatch(words);
		}
		s.google.fail = null;
		await a.renew();
		expect(a.get().error).toBeNull();
	});

	it('a token without drive.file is refused with words that say so', async () => {
		const s = setup();
		s.deps.gis.request = async () => ({ access_token: s.drive.token(), expires_in: 3599, scope: 'openid' });
		const a = createDriveAccount(s.deps);
		await a.connect();
		expect(a.get().phase).toBe('disconnected');
		expect(a.get().error).toMatch(/leave that box ticked/);
		expect(s.kept()).toBeNull();
	});

	it('with no client ID, connect says sign-in is not set up and asks Google nothing', async () => {
		const s = setup({ clientId: '' });
		const a = createDriveAccount(s.deps);
		await a.connect();
		expect(s.requests).toHaveLength(0);
		expect(a.get().error).toMatch(/not set up/);
	});

	it('a reply that lands after a disconnect is ignored', async () => {
		const s = setup();
		let release: () => void = () => {};
		const gate = new Promise<void>((r) => (release = r));
		const request = s.deps.gis.request;
		s.deps.gis.request = async (id, p) => {
			await gate;
			return request(id, p);
		};
		const a = createDriveAccount(s.deps);
		const pending = a.connect();
		await a.disconnect();
		release();
		await pending;
		expect(a.get().phase).toBe('disconnected');
		expect(s.kept()).toBeNull();
	});

	it('follows another tab: a disconnect there signs this tab out, a switch there drops this tab’s token', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.connect();
		const before = s.kept();
		s.setKept(null);
		a.storageChanged();
		expect(a.get().phase).toBe('disconnected');
		await Promise.resolve();
		s.setKept(before);
		a.storageChanged();
		expect(a.get().phase).toBe('paused');
		await a.renew();
		s.setKept(JSON.stringify({ ...JSON.parse(before ?? '{}'), permissionId: 'perm-someone-else' }));
		a.storageChanged();
		expect(a.get().phase).toBe('paused');
		expect(a.get().account?.permissionId).toBe('perm-someone-else');
	});
});

describe('the kept account', () => {
	it('rejects anything malformed, and any photo that is not a small image data URL', () => {
		const good = { v: 1, name: 'Ada', photo: 'data:image/png;base64,iVBORw0KGgo=', permissionId: 'p1', connectedAt: 1 };
		expect(parseAccount(JSON.stringify(good))).toEqual(good);
		for (const photo of ['https://evil.example/a.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', `data:image/png;base64,${'A'.repeat(100_000)}`]) {
			expect(parseAccount(JSON.stringify({ ...good, photo }))?.photo).toBeNull();
		}
		for (const bad of ['', '{', 'null', JSON.stringify({ ...good, v: 2 }), JSON.stringify({ ...good, permissionId: '' })]) expect(parseAccount(bad)).toBeNull();
	});

	it('photoDataUrl round-trips the bytes', () => {
		const bytes = new Uint8Array(70_000).map((_, i) => i % 251);
		const url = photoDataUrl({ type: 'image/jpeg', bytes: bytes.buffer }) ?? '';
		expect(url.startsWith('data:image/jpeg;base64,')).toBe(true);
		expect(new Uint8Array(Buffer.from(url.split(',')[1], 'base64'))).toEqual(bytes);
		expect(photoDataUrl(null)).toBeNull();
	});
});

