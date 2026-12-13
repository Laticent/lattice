// @vitest-environment node
/**
 * The sync engine over the fake Drive server (slice 6, design §6.3, §6.4 and §10's proof): two memory vaults are two
 * devices on one account, each with its own deck engine, on a controlled clock (HARD RULE #32). Backoff jitter and
 * the merge property test are seeded, and each seed is in its test's name.
 */
import { describe, expect, it } from 'vitest';
import { DeckVault } from '../../components/studio/deck-vault';
import { DRIVE_FILE_SCOPE } from '../drive-auth/protocol';
import { TokenCore } from '../drive-auth/token-core';
import { type FakeDrive, fakeDrive } from '../vault/fake-drive.test-helper';
import { openMemoryVault } from '../vault/memory';
import type { VaultHandle } from '../vault/types';
import { BACKOFF_CAP_MS, backoffMs, seeded } from './drive-api';
import { type Clock, POLL_ACTIVE_MS, POLL_IDLE_MS, SyncEngine, WRITE_DEBOUNCE_MS } from './engine';
import { memoryStore } from './store';

type Timer = { at: number; fn: () => void; seq: number };

/** A clock that moves only when the test says. `advance` fires due timers in order and lets each cycle settle. */
function manualClock(start = Date.UTC(2026, 0, 1)) {
	let t = start;
	let seq = 0;
	const timers: Timer[] = [];
	const clock: Clock & { advance(ms: number): Promise<void>; pending(): number } = {
		now: () => t,
		setTimeout(fn, ms) {
			const h = { at: t + Math.max(0, ms), fn, seq: seq++ };
			timers.push(h);
			return h;
		},
		clearTimeout(h) {
			const i = timers.indexOf(h as Timer);
			if (i >= 0) timers.splice(i, 1);
		},
		async advance(ms) {
			const end = t + ms;
			for (;;) {
				await settle();
				timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
				const next = timers[0];
				if (!next || next.at > end) break;
				timers.shift();
				t = next.at;
				next.fn();
			}
			t = end;
			await settle();
		},
		pending: () => timers.length,
	};
	return clock;
}

/** Let every promise chain started so far run to its next timer. */
async function settle() {
	for (let i = 0; i < 50; i++) await new Promise<void>((r) => setImmediate(r));
}

type Dev = { name: string; vault: VaultHandle; decks: DeckVault; engine: SyncEngine; core: TokenCore };

async function device(drive: FakeDrive, clock: ReturnType<typeof manualClock>, name: string, opts: { seed?: number; bigBytes?: number; account?: string } = {}): Promise<Dev> {
	const vault = await openMemoryVault();
	const decks = new DeckVault({ vault, slot: 0, now: clock.now });
	const dev = drive.device(name);
	const core = new TokenCore((u, i) => dev.fetch(u, i), clock.now);
	core.adopt(drive.token(opts.account ?? 'me', 400 * 24 * 3600_000), 30 * 24 * 3600, DRIVE_FILE_SCOPE, null);
	await core.profile({ photo: false });
	const engine = new SyncEngine({
		vault,
		call: (p, i) => core.drive(p, i),
		token: async () => core.status(),
		store: memoryStore(),
		decks: decks.syncHooks(),
		clock,
		seed: opts.seed ?? 1,
		visible: () => true,
		bigBytes: opts.bigBytes,
	});
	return { name, vault, decks, engine, core };
}

/** A storage action on each device, then time moves (backoff sleeps on the clock) until every cycle has finished. */
async function run(clock: ReturnType<typeof manualClock>, ...devs: Dev[]) {
	let done = false;
	const all = Promise.all(devs.map((d) => d.engine.syncNow().then(() => d.engine.idle()))).finally(() => {
		done = true;
	});
	for (let i = 0; i < 600 && !done; i++) await clock.advance(i === 0 ? 0 : 1_000);
	await all;
}

/** Save `next` in a device's deck engine, from the text that device has now. */
async function edit(d: Dev, id: string, fn: (t: string) => string) {
	const base = (await d.decks.fullText(id)) ?? '';
	await d.decks.save(id, base, fn(base));
}

const lines = (...l: string[]) => `${l.join('\n')}\n`;

describe('sync engine: two devices on the fake Drive', () => {
	it('carries a new deck from one device to the other, and edits both ways', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('q3', '', lines('# Q3', 'Revenue up'));
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b);
		expect(await b.decks.readDeck('q3')).toBe(lines('# Q3', 'Revenue up'));
		expect(drive.files().some((f) => f.path === 'Lattice/Decks/q3.md')).toBe(true);
		// b edits; a sees it after b's minute is up.
		await edit(b, 'q3', (t) => `${t}Costs flat\n`);
		await clock.advance(61_000);
		await run(clock, b);
		await run(clock, a);
		expect(await a.decks.readDeck('q3')).toBe(lines('# Q3', 'Revenue up', 'Costs flat'));
		expect(a.engine.status().phase).toBe('synced');
	});

	it('merges edits made on two devices while both were offline, losing neither', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', lines('one', 'two', 'three'));
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b);
		drive.device('a').offline = true;
		drive.device('b').offline = true;
		await edit(a, 'd', (t) => t.replace('one', 'ONE'));
		await edit(b, 'd', (t) => t.replace('three', 'THREE'));
		await clock.advance(61_000);
		await a.decks.promoteAll();
		await b.decks.promoteAll();
		await run(clock, a);
		expect(a.engine.status().phase).toBe('offline');
		drive.device('a').offline = false;
		drive.device('b').offline = false;
		for (let i = 0; i < 3; i++) await run(clock, a, b);
		const want = lines('ONE', 'two', 'THREE');
		expect(await a.decks.readDeck('d')).toBe(want);
		expect(await b.decks.readDeck('d')).toBe(want);
		expect(new TextDecoder().decode(drive.files().find((f) => f.path === 'Lattice/Decks/d.md')?.bytes ?? new Uint8Array())).toBe(want);
	});

	it('adopts an edit made in Drive once, even when both devices adopt it', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', lines('alpha', 'beta'));
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b);
		const md = drive.files().find((f) => f.path === 'Lattice/Decks/d.md');
		expect(md?.appProperties.ls).toBeTruthy();
		drive.web().update(md?.id as string, 'alpha\r\nbeta\r\ngamma (typed in Drive)\r\n');
		// Both devices poll before either's adoption reaches the other.
		await run(clock, a, b);
		await clock.advance(61_000);
		await a.decks.promoteAll();
		await b.decks.promoteAll();
		for (let i = 0; i < 3; i++) await run(clock, a, b);
		const want = lines('alpha', 'beta', 'gamma (typed in Drive)');
		expect(await a.decks.readDeck('d')).toBe(want);
		expect(await b.decks.readDeck('d')).toBe(want);
	});

	it('carries a delete, and a deck edited here after another device deleted it comes back', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('gone', '', 'x\n');
		await a.decks.save('back', '', 'y\n');
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b);
		expect(await b.decks.readDeck('gone')).toBe('x\n');
		await a.decks.remove('gone');
		await run(clock, a);
		await run(clock, b);
		expect(await b.decks.readDeck('gone')).toBeNull();
		expect(drive.files().find((f) => f.path === 'Lattice/Decks/gone.md')?.trashed).toBe(true);
		// b edits `back` offline while a deletes it: b's edit wins and the deck comes back.
		drive.device('b').offline = true;
		await edit(b, 'back', (t) => `${t}kept\n`);
		await a.decks.remove('back');
		await run(clock, a);
		drive.device('b').offline = false;
		await clock.advance(61_000);
		for (let i = 0; i < 3; i++) await run(clock, b, a);
		expect(await b.decks.readDeck('back')).toBe('y\nkept\n');
		expect(await a.decks.readDeck('back')).toBe('y\nkept\n');
	});

	it('copies Library files both ways and leaves big ones in Drive until opened', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a', { bigBytes: 1000 });
		const b = await device(drive, clock, 'b', { bigBytes: 1000 });
		a.engine.start();
		b.engine.start();
		await a.vault.write('Library/Images/p1.png', new Uint8Array([1, 2, 3]));
		await a.vault.write('Library/Videos/v1.mp4', new Uint8Array(4000).fill(7));
		await a.vault.write('Library/Audio/narration.mp3', new Uint8Array([9]));
		await run(clock, a, b);
		await run(clock, b);
		expect([...new Uint8Array(await (await b.vault.read('Library/Images/p1.png')).arrayBuffer())]).toEqual([1, 2, 3]);
		await expect(b.vault.read('Library/Videos/v1.mp4')).rejects.toMatchObject({ code: 'not-found' });
		expect(b.engine.status().remoteOnly).toBe(1);
		expect(drive.files().some((f) => f.path.includes('Audio'))).toBe(false);
		await b.engine.fetchRemote('Library/Videos/v1.mp4');
		expect((await b.vault.read('Library/Videos/v1.mp4')).size).toBe(4000);
		// The same bytes never upload twice (§6.3, deduplication): b's copy is already Drive's.
		const writes = drive.calls.filter((c) => c.device === 'b' && c.kind === 'write').length;
		await run(clock, b);
		expect(drive.calls.filter((c) => c.device === 'b' && c.kind === 'write').length).toBe(writes);
	});

	it('says Synced only after a poll since the last focus, and pauses on an expired token', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await run(clock, a);
		expect(a.engine.status().phase).toBe('synced');
		a.engine.onFocus();
		expect(a.engine.status().phase).toBe('syncing');
		await clock.advance(0);
		await a.engine.idle();
		expect(a.engine.status().phase).toBe('synced');
		await a.core.signOut();
		await run(clock, a);
		expect(a.engine.status().phase).toBe('paused');
	});

	it('shows a full Drive as a state, stops pushing, and resumes on Sync now', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await run(clock, a);
		drive.setQuota('me', 10);
		await a.vault.write('Library/Images/big.png', new Uint8Array(100));
		await run(clock, a);
		expect(a.engine.status().phase).toBe('quota');
		const writes = drive.calls.filter((c) => c.kind === 'write').length;
		await clock.advance(POLL_ACTIVE_MS);
		await a.engine.idle();
		expect(drive.calls.filter((c) => c.kind === 'write').length).toBe(writes);
		drive.setQuota('me', 1e9);
		await run(clock, a);
		expect(a.engine.status().phase).toBe('synced');
	});

	it('shows a trashed Lattice folder as a state, and recreates it on request', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.vault.write('Library/Images/p.png', new Uint8Array([1]));
		await run(clock, a);
		const root = drive.files().find((f) => f.path === 'Lattice');
		drive.web().trash(root?.id as string);
		await run(clock, a);
		expect(a.engine.status().phase).toBe('folder-missing');
		await a.engine.recreateFolder();
		await a.engine.idle();
		expect(a.engine.status().phase).toBe('synced');
		expect(drive.files().some((f) => f.path === 'Lattice/Library/Images/p.png' && !f.trashed)).toBe(true);
	});

	it('refuses Drive work for a different account (ruling 10)', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.core.adopt(drive.token('other'), 3600, DRIVE_FILE_SCOPE, drive.permissionId('me'));
		await a.core.profile({ photo: false });
		a.engine.start();
		await run(clock, a);
		expect(a.engine.status().phase).toBe('mismatch');
		expect(drive.calls.filter((c) => c.account === 'other' && c.kind !== 'about').length).toBe(0);
	});
});

describe('sync engine: cadence and cost (§6.3, Quotas and cost)', () => {
	it('polls every 60 s while used, every 5 minutes when idle, never while hidden, and debounces writes', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		let visible = true;
		(a.engine as unknown as { visible: () => boolean }).visible = () => visible;
		a.engine.start();
		await run(clock, a);
		const polls = () => drive.calls.filter((c) => c.kind === 'changes').length;
		const p0 = polls();
		await clock.advance(POLL_ACTIVE_MS * 4); // used just now: 60 s
		const active = polls() - p0;
		expect(active).toBeGreaterThanOrEqual(3);
		expect(active).toBeLessThanOrEqual(5);
		await clock.advance(POLL_IDLE_MS * 3); // idle past 5 minutes: every 5 minutes
		const p1 = polls();
		await clock.advance(POLL_IDLE_MS * 3);
		expect(polls() - p1).toBe(3);
		visible = false;
		a.engine.onVisibility();
		const p2 = polls();
		await clock.advance(POLL_IDLE_MS * 6);
		expect(polls()).toBe(p2);
		visible = true;
		a.engine.onVisibility();
		await clock.advance(0);
		await a.engine.idle();
		expect(polls()).toBe(p2 + 1);
		// Three writes inside the debounce make one cycle.
		const c0 = polls();
		await a.vault.write('Library/Images/1.png', new Uint8Array([1]));
		await clock.advance(500);
		await a.vault.write('Library/Images/2.png', new Uint8Array([2]));
		await clock.advance(500);
		await a.vault.write('Library/Images/3.png', new Uint8Array([3]));
		await clock.advance(WRITE_DEBOUNCE_MS + 10);
		await a.engine.idle();
		expect(polls()).toBe(c0 + 1);
	});

	it('retries a 429 and a 403 rateLimitExceeded with seeded backoff capped at 64 s, honoring Retry-After (seed 7)', async () => {
		const rand = seeded(7);
		for (let n = 1; n < 12; n++) expect(backoffMs(n, rand, null)).toBeLessThanOrEqual(BACKOFF_CAP_MS);
		expect(backoffMs(1, seeded(7), 30)).toBe(30_000);
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a', { seed: 7 });
		a.engine.start();
		await run(clock, a);
		drive.fault({ path: '/upload/', status: 429, retryAfter: 7 });
		drive.fault({ path: '/upload/', status: 403, reason: 'rateLimitExceeded' });
		await a.vault.write('Library/Images/x.png', new Uint8Array([5]));
		await run(clock, a);
		expect(a.engine.waits[0]).toBeGreaterThanOrEqual(7_000);
		expect(a.engine.waits.length).toBe(2);
		expect(drive.files().some((f) => f.path === 'Lattice/Library/Images/x.png')).toBe(true);
		// The same seed replays the same waits.
		const again = seeded(7);
		expect([backoffMs(1, again, 7), backoffMs(2, again, null)]).toEqual(a.engine.waits);
	});

	it('survives a reply lost after Drive did the work, without a duplicate file', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await run(clock, a);
		await a.vault.write('Library/Images/x.png', new Uint8Array([5]));
		drive.fault({ path: '/upload/', network: 'after' });
		await run(clock, a);
		await run(clock, a);
		const copies = drive.files().filter((f) => f.path === 'Lattice/Library/Images/x.png' && !f.trashed);
		expect(copies.length).toBe(1);
	});

	it('measures the quota units an hour of editing spends (one device, a save every 30 s)', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.decks.save('d', '', 'start\n');
		await run(clock, a);
		const u0 = drive.units();
		const calls0 = drive.calls.length ? drive.calls[drive.calls.length - 1].seq : 0;
		for (let s = 0; s < 120; s++) {
			await edit(a, 'd', (t) => `${t}line ${s}\n`);
			a.engine.noteActivity();
			await clock.advance(30_000);
		}
		await a.engine.idle();
		const hour = drive.units() - u0;
		const by: Record<string, number> = {};
		for (const c of drive.calls) if (c.seq > calls0) by[c.kind] = (by[c.kind] ?? 0) + c.units;
		// Reported in the PR body and the README. The design's range is 150 to about 400 units a minute (§6.3).
		console.log(`quota units, one hour of editing, one device: ${hour}`, by);
		expect(hour).toBeLessThanOrEqual(400 * 60);
		expect((await a.decks.readDeck('d'))?.endsWith('line 119\n')).toBe(true);
	});
});

describe('sync engine: seeded merge property test', () => {
	for (const seed of [11, 23, 37, 41, 53, 67]) {
		it(`two devices editing one deck at random, online and off, converge with every edit kept (seed ${seed})`, async () => {
			const rand = seeded(seed);
			const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
			const drive = fakeDrive();
			const clock = manualClock();
			const a = await device(drive, clock, 'a', { seed });
			const b = await device(drive, clock, 'b', { seed: seed + 1 });
			a.engine.start();
			b.engine.start();
			await a.decks.save('d', '', 'seed\n');
			await a.decks.promoteAll();
			await run(clock, a, b);
			await run(clock, b);
			const tokens: string[] = [];
			for (let step = 0; step < 24; step++) {
				const d = pick([a, b]);
				const r = rand();
				if (r < 0.6) {
					const tok = `t${seed}-${step}`;
					tokens.push(tok);
					await edit(d, 'd', (t) => {
						const ls = t.split('\n');
						ls.splice(Math.floor(rand() * ls.length), 0, tok);
						return ls.join('\n');
					});
				} else if (r < 0.75) drive.device(d.name).offline = !drive.device(d.name).offline;
				else if (r < 0.9) await clock.advance(61_000);
				else await run(clock, d);
				await clock.advance(1_000);
			}
			drive.device('a').offline = false;
			drive.device('b').offline = false;
			await clock.advance(61_000);
			await a.decks.promoteAll();
			await b.decks.promoteAll();
			for (let i = 0; i < 4; i++) {
				await run(clock, a, b);
				await clock.advance(61_000);
			}
			const ta = await a.decks.readDeck('d');
			const tb = await b.decks.readDeck('d');
			expect(ta).toBe(tb);
			for (const t of tokens) expect(ta?.split('\n').filter((l) => l === t).length, `${t} once (seed ${seed})`).toBe(1);
		});
	}
});
