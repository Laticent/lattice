// @vitest-environment node
/**
 * The account store's phases (design §4.2, rulings 9, 10 and 14): connect asks once with consent, a fresh tab
 * starts paused (the quiet pause), only a storage action renews and it names the kept account as Google's login
 * hint, a sign-in unused for 7 days is forgotten, a different account asks first, and disconnect revokes and
 * deletes the name and photo. Driven over a real TokenCore on the fake Drive,
 * with a stubbed Google Identity Services and a controlled clock.
 */
import { describe, expect, it } from 'vitest';
import { fakeDrive } from '../vault/fake-drive.test-helper';
import { type AccountDeps, createDriveAccount, photoDataUrl } from './account';
import { cleanHint, FORGET_AFTER_MS, parseAccount, type StoredAccount } from './account-store';
import type { TokenReply } from './gis';
import { DRIVE_FILE_SCOPE } from './protocol';
import { REVOKE_URL, TokenCore } from './token-core';

function setup(opts: { clientId?: string; gisReady?: boolean } = {}) {
	const drive = fakeDrive();
	const dev = drive.device('a');
	const net = { photos: 0, revokes: [] as string[], revokeDown: false };
	const core = new TokenCore(async (u, i) => {
		if (u === REVOKE_URL) {
			if (net.revokeDown) throw new TypeError('Failed to fetch');
			const t = new URLSearchParams(String(i?.body)).get('token') ?? '';
			net.revokes.push(t);
			drive.revoke(t);
			return new Response('');
		}
		if (u.startsWith('https://lh3.')) {
			net.photos++;
			return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } });
		}
		return dev.fetch(u, i);
	}, () => drive.now());
	let kept: string | null = null;
	const timers: { fn: () => void; at: number }[] = [];
	const requests: Array<{ prompt: string }> = [];
	/** The login hint each request carried, in order. */
	const hints: Array<string | null> = [];
	const issued: string[] = [];
	let gisLoaded = opts.gisReady ?? true;
	let preloads = 0;
	/** Who Google signs in next, and how it answers. */
	const google = { account: 'me', fail: null as string | null };
	const deps: AccountDeps = {
		context: {
			adopt: async (t, e, sc, x) => core.adopt(t, e, sc, x),
			profile: (photo) => core.profile({ photo }),
			confirm: async (p) => core.confirm(p),
			discard: (t) => core.discard(t),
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
			request: async (_id, prompt, hint): Promise<TokenReply> => {
				requests.push({ prompt });
				hints.push(hint);
				if (google.fail) throw google.fail;
				const t = drive.token(google.account);
				issued.push(t);
				return { access_token: t, expires_in: 3599, scope: DRIVE_FILE_SCOPE };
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
	/** Whether Google still accepts `token`. */
	const live = async (token: string) => {
		const probe = new TokenCore((u, i) => drive.device('probe').fetch(u, i), () => drive.now());
		probe.adopt(token, 3599, DRIVE_FILE_SCOPE);
		return probe.profile({ photo: false }).then(() => true, () => false);
	};
	return { drive, core, deps, requests, hints, issued, net, live, google, advance, kept: () => kept, setKept: (v: string | null) => (kept = v), preloads: () => preloads };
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
		// What is kept: name, photo, permission id, the email as the login hint, times. Never the token.
		const kept = s.kept() ?? '';
		expect(Object.keys(JSON.parse(kept)).sort()).toEqual(['connectedAt', 'hint', 'name', 'permissionId', 'photo', 'usedAt', 'v']);
		expect(JSON.parse(kept).hint).toBe('me@example.test');
		expect(kept).not.toMatch(/fake-token/);
		// A first connect has no account to hint: Google's chooser.
		expect(s.hints).toEqual([null]);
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

	it('a renewal names the kept account as Google’s login hint; with no email kept, Google’s chooser', async () => {
		const s = setup();
		await createDriveAccount(s.deps).connect();
		const tab2 = createDriveAccount(s.deps);
		await tab2.renew();
		expect(s.hints).toEqual([null, 'me@example.test']);
		// A record kept before the hint existed (or an account with no email) renews with no hint.
		s.setKept(JSON.stringify({ v: 1, name: 'Ada', photo: null, permissionId: s.drive.permissionId('me'), connectedAt: s.drive.now() }));
		await createDriveAccount(s.deps).renew();
		expect(s.hints.at(-1)).toBeNull();
		// The renewal fills the hint in from about.get.
		expect(JSON.parse(s.kept() ?? '{}').hint).toBe('me@example.test');
	});

	it('a renewal with Google’s script not yet loaded loads it first, then asks', async () => {
		const s = setup({ gisReady: false });
		s.setKept(JSON.stringify({ v: 1, name: 'Ada', photo: null, permissionId: s.drive.permissionId('me'), connectedAt: s.drive.now() }));
		const a = createDriveAccount(s.deps);
		await a.renew();
		expect(s.preloads()).toBe(1);
		expect(s.requests).toEqual([{ prompt: '' }]);
		expect(a.get().phase).toBe('connected');
	});

	it('a sign-in unused for 7 days is forgotten: on load, and in a tab left open', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.connect();
		const usedAt = JSON.parse(s.kept() ?? '{}').usedAt;
		expect(usedAt).toBe(s.drive.now());
		// A day later a renewal moves the clock on the forget window.
		s.advance(24 * 3600_000);
		a.settle();
		await a.renew();
		expect(JSON.parse(s.kept() ?? '{}').usedAt).toBe(s.drive.now());
		// Just short of 7 days unused: still kept, paused.
		s.advance(FORGET_AFTER_MS - 1);
		a.settle();
		expect(a.get().phase).toBe('paused');
		expect(createDriveAccount(s.deps).get().phase).toBe('paused');
		// At 7 days: a fresh tab starts disconnected and the record is gone; the open tab forgets on its next look.
		s.advance(1);
		expect(createDriveAccount(s.deps).get().phase).toBe('disconnected');
		expect(s.kept()).toBeNull();
		a.settle();
		expect(a.get()).toMatchObject({ phase: 'disconnected', account: null });
		// Nothing was asked of Google to forget it, and a renew now does nothing.
		const asked = s.requests.length;
		await a.renew();
		expect(s.requests).toHaveLength(asked);
	});

	it('a record kept before usedAt existed counts from connectedAt', () => {
		const s = setup();
		s.setKept(JSON.stringify({ v: 1, name: 'Ada', photo: null, permissionId: 'p1', connectedAt: s.drive.now() - FORGET_AFTER_MS }));
		expect(createDriveAccount(s.deps).get().phase).toBe('disconnected');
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
		// The worker already refuses Drive work for the other account before anyone answers.
		expect(s.core.status()).toMatchObject({ valid: true, matches: false });
		await a.keepMine();
		expect(a.get().phase).toBe('paused');
		expect(s.core.status().valid).toBe(false);
		// Forgotten, not revoked: a revoke would end that account's Lattice sign-in on its other devices.
		expect(await s.live(s.issued.at(-1) ?? '')).toBe(true);

		await a.renew();
		expect(a.get().phase).toBe('mismatch');
		await a.switchToOther();
		expect(a.get().phase).toBe('connected');
		expect(s.core.status().matches).toBe(true);
		expect(parseAccount(s.kept())?.name).toBe('Grace Hopper');
	});

	it('disconnect revokes at Google and deletes the name and photo', async () => {
		const s = setup();
		let issued = '';
		const request = s.deps.gis.request;
		s.deps.gis.request = async (id, p, h) => {
			const r = await request(id, p, h);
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
			['denied', /canceled/],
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
		s.deps.gis.request = async (id, p, h) => {
			await gate;
			return request(id, p, h);
		};
		const a = createDriveAccount(s.deps);
		const pending = a.connect();
		await a.disconnect();
		release();
		await pending;
		expect(a.get().phase).toBe('disconnected');
		expect(s.kept()).toBeNull();
		// The late token is revoked, never adopted, and no Drive call was made with it.
		expect(s.core.status().valid).toBe(false);
		expect(await s.live(s.issued[0])).toBe(false);
		expect(s.drive.calls.filter((c) => c.kind === 'about' && c.device === 'a')).toHaveLength(0);
	});

	it('a Disconnect while the profile is being read revokes the token that just landed', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		let release: () => void = () => {};
		const gate = new Promise<void>((r) => (release = r));
		let entered: () => void = () => {};
		const reading = new Promise<void>((r) => (entered = r));
		const profile = s.deps.context.profile;
		s.deps.context.profile = async (p) => {
			entered();
			await gate;
			return profile(p);
		};
		const pending = a.connect();
		await reading; // the token is adopted and about.get has started
		await a.disconnect();
		release();
		await pending;
		expect(a.get().phase).toBe('disconnected');
		expect(s.core.status().valid).toBe(false);
		expect(await s.live(s.issued[0])).toBe(false);
	});

	it('a failed about.get forgets the token it adopted', async () => {
		const s = setup();
		s.drive.fault({ path: '/drive/v3/about', status: 500 });
		const a = createDriveAccount(s.deps);
		await a.connect();
		expect(a.get().phase).toBe('disconnected');
		expect(s.core.status().valid).toBe(false);
	});

	it('renewal keeps the photo already kept and does not fetch it again', async () => {
		const s = setup();
		s.drive.setProfile('me', { photoLink: 'https://lh3.googleusercontent.com/a/x=s64' });
		const a = createDriveAccount(s.deps);
		await a.connect();
		expect(s.net.photos).toBe(1);
		const photo = a.get().account?.photo;
		expect(photo).toMatch(/^data:image\/png;base64,/);
		a.lost('expired');
		await a.renew();
		a.lost('expired');
		await a.renew();
		expect(s.net.photos).toBe(1);
		expect(a.get().account?.photo).toBe(photo);
	});

	it('a laptop that slept past the timer reads paused, and the chip renews it', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.connect();
		s.drive.advance(3600_000); // the clock moved; the timer did not fire
		expect(a.get().phase).toBe('connected');
		a.settle();
		expect(a.get().phase).toBe('paused');
		await a.renew();
		expect(a.get().phase).toBe('connected');
	});

	it('the quiet pause: a lapse or a revoke opens no window; the next storage action renews', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.connect();
		a.lost('revoked');
		a.settle();
		expect(a.get()).toMatchObject({ phase: 'paused', pausedBy: 'revoked' });
		expect(s.requests).toHaveLength(1);
		await a.renew();
		expect(s.requests.at(-1)).toEqual({ prompt: '' });
		expect(a.get().phase).toBe('connected');
	});

	it('a Disconnect that cannot reach Google says the sign-in ends within the hour', async () => {
		const s = setup();
		const a = createDriveAccount(s.deps);
		await a.connect();
		s.net.revokeDown = true;
		await a.disconnect();
		expect(a.get().phase).toBe('disconnected');
		expect(a.get().error).toMatch(/within the hour/);
	});

	it('choosing the other account while another tab disconnects does not bring an account back', async () => {
		const s = setup();
		await createDriveAccount(s.deps).connect();
		const a = createDriveAccount(s.deps);
		s.google.account = 'other';
		await a.renew();
		expect(a.get().phase).toBe('mismatch');
		const switching = a.switchToOther();
		s.setKept(null);
		a.storageChanged();
		await switching;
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
		const good = { v: 1, name: 'Ada', photo: 'data:image/png;base64,iVBORw0KGgo=', permissionId: 'p1', hint: 'ada@example.com', connectedAt: 1, usedAt: 2 };
		expect(parseAccount(JSON.stringify(good))).toEqual(good);
		// The photo kept apart wins, and a tampered name is cleaned on the way out.
		expect(parseAccount(JSON.stringify({ ...good, photo: undefined }), good.photo)).toEqual(good);
		expect(parseAccount(JSON.stringify({ ...good, name: '\u202eevil\u0000\n' }))?.name).toBe('evil');
		for (const photo of ['https://evil.example/a.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', `data:image/png;base64,${'A'.repeat(100_000)}`]) {
			expect(parseAccount(JSON.stringify({ ...good, photo }))?.photo).toBeNull();
		}
		for (const hint of ['ada', 'a b@c.d', 'a@b', '"a"@b.c', '<a@b.c>', `${'a'.repeat(250)}@b.cd`, 42]) {
			expect(parseAccount(JSON.stringify({ ...good, hint }))?.hint, String(hint)).toBeNull();
		}
		expect(cleanHint('Ada.Lovelace+deck@example.co.uk')).toBe('Ada.Lovelace+deck@example.co.uk');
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

