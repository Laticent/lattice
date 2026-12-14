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
import { type Clock, COMPACT_AT, FORMAT, LEASE_PROP, type LibraryHooks, POLL_ACTIVE_MS, POLL_FLOOR_MS, POLL_IDLE_MS, ROOT_SETTLE_MS, SyncEngine, WRITE_DEBOUNCE_MS } from './engine';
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

/** Every engine in the test, so time moves only once each has finished its work or waits on the clock. */
const engines = new Set<SyncEngine>();

/** Wait on a signal, not a count (HARD RULE #32): until no engine is working (`busy()`: a cycle running and not asleep
 *  on the clock). Crypto and IndexedDB-shaped awaits finish on real time, so a fixed number of ticks loses the race
 *  under load (the checker's finding 2). */
async function settle() {
	const tick = () => new Promise<void>((r) => setImmediate(r));
	await tick();
	for (let i = 0; i < 100_000 && [...engines].some((e) => e.busy()); i++) await tick();
	await tick();
}

type Dev = { name: string; vault: VaultHandle; decks: DeckVault; engine: SyncEngine; core: TokenCore };

async function device(drive: FakeDrive, clock: ReturnType<typeof manualClock>, name: string, opts: { seed?: number; bigBytes?: number; account?: string; library?: LibraryHooks } = {}): Promise<Dev> {
	// Seeded ids (#32): a device's id feeds its Yjs client ids, so a failing seed must replay with the same ones.
	let n = 0;
	const vault = await openMemoryVault({ randomId: () => `${name}-${String(++n).padStart(6, '0')}` });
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
		library: opts.library,
	});
	engines.add(engine);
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
async function sha(text: string): Promise<string> {
	const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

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

describe('sync engine: what the trio found (deletes, chained adoption, honest status, format)', () => {
	/** Two devices with deck `d` synced to both. */
	async function pair(text: string) {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', text);
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b);
		return { drive, clock, a, b };
	}
	const mdOf = (drive: FakeDrive) => drive.files().find((f) => f.path === 'Lattice/Decks/d.md' && !f.trashed);

	it('adopts two plain-LF edits made in Drive in a row, each once, on both devices', async () => {
		const { drive, clock, a, b } = await pair(lines('alpha', 'beta'));
		const id = mdOf(drive)?.id as string;
		drive.web().update(id, lines('alpha', 'beta', 'gamma'));
		await run(clock, a, b);
		// Before either device has re-stamped deck.md (the adoption waits in a pending file), a second edit.
		drive.web().update(id, lines('alpha', 'beta', 'gamma', 'delta'));
		await run(clock, a, b);
		await clock.advance(61_000);
		await a.decks.promoteAll();
		await b.decks.promoteAll();
		for (let i = 0; i < 3; i++) await run(clock, a, b);
		const want = lines('alpha', 'beta', 'gamma', 'delta');
		expect(await a.decks.readDeck('d')).toBe(want);
		expect(await b.decks.readDeck('d')).toBe(want);
		expect(new TextDecoder().decode(mdOf(drive)?.bytes ?? new Uint8Array())).toBe(want);
		// Re-stamped: the next outside edit chains from here.
		expect(mdOf(drive)?.appProperties.ls).toBe(await sha(want));
	});

	it('a deck.md trashed or moved out of Lattice/ in Drive deletes nothing; it comes back from the doc', async () => {
		const { drive, clock, a, b } = await pair(lines('keep me'));
		drive.web().trash(mdOf(drive)?.id as string);
		await run(clock, a, b);
		await run(clock, a, b);
		expect(await a.decks.readDeck('d')).toBe(lines('keep me'));
		expect(await b.decks.readDeck('d')).toBe(lines('keep me'));
		expect(new TextDecoder().decode(mdOf(drive)?.bytes ?? new Uint8Array())).toBe(lines('keep me'));
	});

	it('a .lattice/ folder trashed in Drive deletes nothing here, and goes up again', async () => {
		const { drive, clock, a, b } = await pair(lines('doc files'));
		const meta = drive.files().find((f) => f.path === 'Lattice/.lattice');
		drive.web().trash(meta?.id as string);
		await run(clock, a, b);
		await run(clock, a, b);
		expect(await a.decks.fullText('d')).toBe(lines('doc files'));
		expect(await b.decks.fullText('d')).toBe(lines('doc files'));
		expect(drive.files().some((f) => /^Lattice\/\.lattice\/decks\/d\/base-/.test(f.path) && !f.trashed)).toBe(true);
	});

	it('a deck.md renamed in Drive stays the same deck: no copy, no endless re-check', async () => {
		const { drive, clock, a, b } = await pair(lines('one'));
		const id = mdOf(drive)?.id as string;
		drive.web().rename(id, 'Renamed in Drive.md');
		drive.web().update(id, lines('one', 'two'));
		await run(clock, a, b);
		await edit(a, 'd', (t) => `${t}three\n`);
		const before = drive.calls.length;
		await clock.advance(61_000);
		for (let i = 0; i < 3; i++) await run(clock, a, b);
		expect(drive.calls.length - before).toBeLessThan(200);
		expect(await a.decks.readDeck('d')).toBe(lines('one', 'two', 'three'));
		expect(await b.decks.readDeck('d')).toBe(lines('one', 'two', 'three'));
		expect(await a.decks.readDeck('Renamed in Drive')).toBeNull();
	});

	it('a Decks folder trashed in Drive keeps decks made afterwards', async () => {
		const { drive, clock, a, b } = await pair(lines('old'));
		drive.web().trash(drive.files().find((f) => f.path === 'Lattice/Decks')?.id as string);
		await run(clock, a, b);
		await a.decks.save('fresh', '', 'new deck\n');
		await a.decks.promoteAll();
		for (let i = 0; i < 2; i++) await run(clock, a, b);
		expect(await a.decks.readDeck('fresh')).toBe('new deck\n');
		expect(await b.decks.readDeck('fresh')).toBe('new deck\n');
		expect(await a.decks.readDeck('d')).toBe(lines('old'));
		expect(drive.files().some((f) => f.path === 'Lattice/Decks/fresh.md' && !f.trashed)).toBe(true);
	});

	it('a deck deleted in Lattice is deleted on the other device through its tombstone', async () => {
		const { drive, clock, a, b } = await pair(lines('bye'));
		await a.decks.remove('d');
		await run(clock, a);
		expect(drive.files().some((f) => f.path === 'Lattice/.lattice/deleted/d.json' && !f.trashed)).toBe(true);
		await run(clock, b);
		expect(await b.decks.readDeck('d')).toBeNull();
		// A deck made again with that id clears its tombstone.
		await a.decks.save('d', '', 'again\n');
		await a.decks.promoteAll();
		await run(clock, a);
		expect(drive.files().some((f) => f.path === 'Lattice/.lattice/deleted/d.json' && !f.trashed)).toBe(false);
		await run(clock, b);
		expect(await b.decks.readDeck('d')).toBe('again\n');
	});

	/** Bring a deleted deck back from the vault's Trash, as a Trash list will: deck.md first, so a deck made again at that
	 *  id refuses the whole restore (`exists`) before any old doc file lands in its folder; then every doc file its delete
	 *  put in the Trash (bookkeeping removes erase, so nothing else there has a `purgeAt`). */
	async function restoreDeck(d: Dev, id: string) {
		await d.vault.restore(`Decks/${id}.md`);
		const all = await d.vault.list(`.lattice/decks/${id}`, { recursive: true, tombstones: true });
		const docs = all.filter((e) => e.purgeAt !== undefined);
		for (const e of docs) await d.vault.restore(e.path);
		return 1 + docs.length;
	}

	it('a deck restored from the Trash after its delete reached Drive comes back on every device, and its tombstone goes', async () => {
		const { drive, clock, a, b } = await pair(lines('keep me'));
		await a.decks.remove('d');
		await run(clock, a);
		await run(clock, b);
		expect(await b.decks.readDeck('d')).toBeNull();
		expect(mdOf(drive)).toBeUndefined();
		// Restored on a: a new revision of each file, so sync sends the deck up again as new files and trashes the tombstone.
		expect(await restoreDeck(a, 'd')).toBeGreaterThan(1);
		expect(await a.decks.readDeck('d')).toBe('keep me\n');
		await run(clock, a);
		expect(drive.files().some((f) => f.path === 'Lattice/.lattice/deleted/d.json' && !f.trashed)).toBe(false);
		expect(mdOf(drive)).toBeDefined();
		await run(clock, b);
		expect(await b.decks.fullText('d')).toBe('keep me\n');
		// And it is a deck like any other again: an edit on b reaches a.
		await edit(b, 'd', (t) => `${t}and this\n`);
		await b.decks.promoteAll();
		await run(clock, b);
		await run(clock, a);
		expect(await a.decks.fullText('d')).toBe(lines('keep me', 'and this'));
	});

	it('a restore never overwrites: a deck made again at the same id since the delete keeps its own text', async () => {
		const { clock, a, b } = await pair(lines('first'));
		await a.decks.remove('d');
		await run(clock, a);
		await run(clock, b);
		// b makes a new deck at the same id, which reaches a; a's Trash still holds the old one.
		await b.decks.save('d', '', 'second\n');
		await b.decks.promoteAll();
		await run(clock, b);
		await run(clock, a);
		expect(await a.decks.fullText('d')).toBe('second\n');
		const inTrash = async () => (await a.vault.list('.lattice/decks/d', { recursive: true, tombstones: true })).filter((e) => e.purgeAt !== undefined).map((e) => e.path);
		const before = await inTrash();
		expect(before.length).toBeGreaterThan(0);
		await expect(restoreDeck(a, 'd')).rejects.toMatchObject({ code: 'exists' });
		expect(await a.decks.fullText('d')).toBe('second\n');
		// No old doc file came back into the new deck's folder: every one is still in the Trash.
		expect(await inTrash()).toEqual(before);
	});

	it('is not Synced while an edit waits in a pending file', async () => {
		const { clock, a } = await pair(lines('x'));
		expect(a.engine.status().phase).toBe('synced');
		await edit(a, 'd', (t) => `${t}y\n`);
		await run(clock, a);
		expect(a.engine.status().phase).toBe('syncing');
		expect(a.engine.status().pending).toBeGreaterThan(0);
		await clock.advance(61_000);
		await run(clock, a);
		expect(a.engine.status().phase).toBe('synced');
	});

	it('stops at a Drive folder a newer Lattice marked, touching nothing', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		drive.web().create({ name: 'Lattice', mimeType: 'application/vnd.google-apps.folder', appProperties: { latticeRoot: '1', latticeFormat: String(FORMAT + 1) } });
		const root = drive.files().find((f) => f.path === 'Lattice');
		drive.web().grant(root?.id as string);
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.vault.write('Library/Images/p.png', new Uint8Array([1]));
		await run(clock, a);
		expect(a.engine.status().phase).toBe('update-required');
		expect(drive.calls.filter((c) => c.kind === 'write').length).toBe(0);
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
		// Three writes inside the debounce make one cycle; past the poll floor it polls once.
		await clock.advance(POLL_FLOOR_MS + 1);
		const c0 = polls();
		await a.vault.write('Library/Images/1.png', new Uint8Array([1]));
		await clock.advance(500);
		await a.vault.write('Library/Images/2.png', new Uint8Array([2]));
		await clock.advance(500);
		await a.vault.write('Library/Images/3.png', new Uint8Array([3]));
		await clock.advance(WRITE_DEBOUNCE_MS + 10);
		await a.engine.idle();
		expect(polls()).toBe(c0 + 1);
		expect(['1', '2', '3'].every((n) => drive.files().some((f) => f.path === `Lattice/Library/Images/${n}.png`))).toBe(true);
		// A write inside the poll floor goes up without a poll (§6.3, quota).
		const c1 = polls();
		await a.vault.write('Library/Images/4.png', new Uint8Array([4]));
		await clock.advance(WRITE_DEBOUNCE_MS + 10);
		await a.engine.idle();
		expect(polls()).toBe(c1);
		expect(drive.files().some((f) => f.path === 'Lattice/Library/Images/4.png')).toBe(true);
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

describe('sync engine: the cost of real typing (§6.3)', () => {
	it('measures an hour of bursty typing: a save every 400 ms for 20 s, then 10 s still', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.decks.save('d', '', 'start\n');
		await run(clock, a);
		const u0 = drive.units();
		const calls0 = drive.calls.length ? drive.calls[drive.calls.length - 1].seq : 0;
		let n = 0;
		for (let burst = 0; burst < 120; burst++) {
			for (let k = 0; k < 50; k++) {
				const tok = n++;
				await edit(a, 'd', (t) => `${t}w${tok}\n`);
				a.engine.noteActivity();
				await clock.advance(400);
			}
			await clock.advance(10_000);
		}
		await a.engine.idle();
		const hour = drive.units() - u0;
		const by: Record<string, number> = {};
		for (const c of drive.calls) if (c.seq > calls0) by[c.kind] = (by[c.kind] ?? 0) + c.units;
		console.log(`quota units, one hour of bursty typing (6,000 saves), one device: ${hour}`, by);
		// The design's one-tab rate is 150 a minute: one 100-unit poll and at most one 50-unit update file (§6.3). This
		// device also sends deck.md and its head file with each update file, so allow their 100 a minute on top.
		expect(hour).toBeLessThanOrEqual(250 * 60);
		expect((await a.decks.fullText('d'))?.includes(`w${n - 1}\n`)).toBe(true);
		// Once typing stops, deck.md reaches Drive within the minute's update file and the next poll.
		await clock.advance(POLL_ACTIVE_MS * 2 + 1_000);
		await run(clock, a);
		const md = drive.files().find((f) => f.path === 'Lattice/Decks/d.md');
		expect(new TextDecoder().decode(md?.bytes ?? new Uint8Array()).endsWith(`w${n - 1}\n`)).toBe(true);
		expect(a.engine.status().phase).toBe('synced');
	}, 120_000);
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

describe('sync engine: compaction (§6.4, the follow-on slice)', () => {
	const docFiles = (drive: FakeDrive, id: string) => drive.files().filter((f) => !f.trashed && f.path.startsWith(`Lattice/.lattice/decks/${id}/`) && /\.yjsu?$/.test(f.path));
	const localDocFiles = async (d: Dev, id: string) => (await d.vault.list(`.lattice/decks/${id}`, { recursive: true })).filter((e) => !e.deleted && /\/(base-[0-9a-f]+\.yjs|updates\/[^/]+\.yjsu)$/.test(e.path)).map((e) => e.path);

	/** `n` edits on `d`, each its own update file (a minute apart), synced as it goes. */
	async function editMany(clock: ReturnType<typeof manualClock>, d: Dev, id: string, n: number, tag: string, ...others: Dev[]) {
		for (let i = 0; i < n; i++) {
			await edit(d, id, (t) => `${t}${tag}${i}\n`);
			await clock.advance(61_000);
			await d.decks.promoteAll();
			await run(clock, d, ...others);
		}
	}

	it(`compacts a deck past ${COMPACT_AT} update files into one base; the other device drops its copies; a new device walks a few files`, async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', lines('# Deck'));
		await run(clock, a, b);
		await editMany(clock, a, 'd', COMPACT_AT + 2, 'a', b);
		await run(clock, a, b);
		await run(clock, a, b);
		const want = await a.decks.fullText('d');
		for (let i = 0; i < COMPACT_AT + 2; i++) expect(want?.split('\n').filter((l) => l === `a${i}`).length).toBe(1);
		expect(await b.decks.fullText('d')).toBe(want);
		const inDrive = docFiles(drive, 'd');
		expect(inDrive.length, inDrive.map((f) => f.path).join('\n')).toBeLessThan(COMPACT_AT / 2);
		expect(inDrive.filter((f) => /\/base-/.test(f.path)).length).toBe(1);
		// The other device holds the same few files: it dropped what the base holds, and sent none of it back up.
		expect((await localDocFiles(b, 'd')).sort()).toEqual(inDrive.map((f) => f.path.replace(/^Lattice\//, '')).sort());
		// A device that connects now downloads the base and the few update files left, not every edit ever made.
		const c = await device(drive, clock, 'c');
		c.engine.start();
		const before = drive.calls.length;
		await run(clock, c);
		const downloads = drive.calls.slice(before).filter((x) => x.device === 'c' && x.kind === 'download' && /alt=media/.test(x.path));
		expect(downloads.length).toBeLessThan(COMPACT_AT / 2 + 4);
		expect(await c.decks.fullText('d')).toBe(want);
	});

	it('compacts on one device at a time under the lease, and keeps edits both devices made while it ran', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', lines('# Deck'));
		await run(clock, a, b);
		for (let i = 0; i < COMPACT_AT / 2 + 1; i++) {
			await edit(a, 'd', (t) => `${t}a${i}\n`);
			await edit(b, 'd', (t) => `${t}b${i}\n`);
			await clock.advance(61_000);
			await a.decks.promoteAll();
			await b.decks.promoteAll();
			await run(clock, a, b);
		}
		await run(clock, a, b);
		await run(clock, a, b);
		const ta = await a.decks.fullText('d');
		expect(await b.decks.fullText('d')).toBe(ta);
		for (let i = 0; i < COMPACT_AT / 2 + 1; i++) {
			expect(ta?.split('\n').filter((l) => l === `a${i}`).length, `a${i} once`).toBe(1);
			expect(ta?.split('\n').filter((l) => l === `b${i}`).length, `b${i} once`).toBe(1);
		}
		const leases = drive.calls.filter((c) => c.method === 'PATCH' && /\/drive\/v3\/files\//.test(c.path) && !/upload/.test(c.path) && c.kind === 'write');
		expect(leases.length).toBeGreaterThan(0);
		expect(docFiles(drive, 'd').length).toBeLessThan(COMPACT_AT);
	});

	it("waits while another device holds the deck's lease, and compacts once it runs out", async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const x = await device(drive, clock, 'x');
		a.engine.start();
		await a.decks.save('d', '', lines('# Deck'));
		await run(clock, a);
		const folder = drive.files().find((f) => f.path === 'Lattice/.lattice/decks/d');
		const until = clock.now() + 2 * 3600_000;
		const res = await x.core.drive(`/drive/v3/files/${folder?.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appProperties: { [LEASE_PROP]: `x-device:${until}` } }) });
		expect(res.ok).toBe(true);
		await editMany(clock, a, 'd', COMPACT_AT + 2, 'a');
		await run(clock, a);
		expect(docFiles(drive, 'd').length).toBeGreaterThan(COMPACT_AT);
		await clock.advance(until - clock.now() + 1);
		await run(clock, a);
		await run(clock, a);
		expect(docFiles(drive, 'd').length).toBeLessThan(COMPACT_AT / 2);
		const t = await a.decks.fullText('d');
		for (let i = 0; i < COMPACT_AT + 2; i++) expect(t?.split('\n').filter((l) => l === `a${i}`).length).toBe(1);
	});

	it('marks a v1 folder on a device that synced before the upgrade (a settled root), before it compacts', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const x = await device(drive, clock, 'x');
		a.engine.start();
		await a.decks.save('d', '', lines('# Deck'));
		await run(clock, a);
		await clock.advance(ROOT_SETTLE_MS + 1);
		await run(clock, a);
		const root = drive.files().find((f) => f.path === 'Lattice');
		// The folder as a v1 device left it.
		await x.core.drive(`/drive/v3/files/${root?.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appProperties: { latticeFormat: '1' } }) });
		await editMany(clock, a, 'd', COMPACT_AT + 2, 'a');
		await run(clock, a);
		expect(docFiles(drive, 'd').length).toBeLessThan(COMPACT_AT / 2);
		expect(drive.files().find((f) => f.path === 'Lattice')?.appProperties.latticeFormat).toBe(String(FORMAT));
	});

	for (const tag of ['x', 'y']) {
		it(`two compactions in a row leave one base in Drive, and the other device sends no base back (edits tagged ${tag})`, async () => {
			const drive = fakeDrive();
			const clock = manualClock();
			const a = await device(drive, clock, 'a');
			const b = await device(drive, clock, 'b');
			a.engine.start();
			b.engine.start();
			await a.decks.save('d', '', lines('# Deck'));
			await run(clock, a, b);
			await editMany(clock, a, 'd', COMPACT_AT + 2, `${tag}1-`, b);
			await editMany(clock, a, 'd', COMPACT_AT + 2, `${tag}2-`, b);
			for (let i = 0; i < 3; i++) await run(clock, a, b);
			const live = docFiles(drive, 'd').filter((f) => /\/base-/.test(f.path));
			expect(live.length, live.map((f) => f.path).join('\n')).toBe(1);
			expect(drive.calls.filter((c) => c.device === 'b' && c.kind === 'write' && /upload/.test(c.path)).length, 'B uploads nothing: it only reads').toBe(0);
			expect(await b.decks.fullText('d')).toBe(await a.decks.fullText('d'));
		});
	}

	it('marks a v1 Drive folder with the new format before it compacts anything', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		drive.web().create({ name: 'Lattice', mimeType: 'application/vnd.google-apps.folder', appProperties: { latticeRoot: '1', latticeFormat: '1' } });
		const root = drive.files().find((f) => f.path === 'Lattice');
		drive.web().grant(root?.id as string);
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await run(clock, a);
		expect(a.engine.status().phase).toBe('synced');
		expect(drive.files().find((f) => f.path === 'Lattice')?.appProperties.latticeFormat).toBe(String(FORMAT));
	});
});

describe('sync engine: Library records (photos on other devices, the follow-on slice)', () => {
	it('carries a photo record and its bytes, tells the Library what arrived, and leaves a big file in Drive until fetched', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const order: string[] = [];
		const heard: string[][] = [];
		const libA: LibraryHooks = { publish: async () => void order.push('publish'), arrived: async () => {} };
		const libB: LibraryHooks = { publish: async () => {}, arrived: async (p) => void heard.push([...p].sort()) };
		const a = await device(drive, clock, 'a', { library: libA, bigBytes: 1000 });
		const b = await device(drive, clock, 'b', { library: libB, bigBytes: 1000 });
		const pull = drive.calls.length;
		a.engine.start();
		await a.vault.write('.lattice/media/p1.json', JSON.stringify({ v: 1, id: 'p1' }));
		await a.vault.write('Library/Images/p1.png', new Uint8Array(10));
		await a.vault.write('.lattice/media/p2.json', JSON.stringify({ v: 1, id: 'p2' }));
		await a.vault.write('Library/Images/p2.png', new Uint8Array(5000));
		await run(clock, a);
		expect(order[0]).toBe('publish');
		expect(drive.calls.slice(pull).findIndex((c) => c.device === 'a'), 'publish ran before any Drive call of the cycle').toBeGreaterThanOrEqual(0);
		b.engine.start();
		await run(clock, b);
		expect(heard.flat().sort()).toEqual(['.lattice/media/p1.json', '.lattice/media/p2.json', 'Library/Images/p1.png', 'Library/Images/p2.png']);
		expect(await (await b.vault.read('.lattice/media/p2.json')).text()).toContain('"p2"');
		// The big one stayed in Drive, counted as remote-only, until something fetches it.
		await expect(b.vault.read('Library/Images/p2.png')).rejects.toThrow();
		expect(b.engine.status().remoteOnly).toBe(1);
		expect((await b.engine.fetchRemote('Library/Images/p2.png'))?.bytes).toBe(5000);
		expect(b.engine.status().remoteOnly).toBe(0);
	});
});

describe('sync engine: the review of an outside edit (§6.4, §7; the follow-on slice)', () => {
	it('the device that adopts first asks; the other keeps its claim; an answer closes the question on both', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', lines('# A', '', '---', '', '# B'));
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b);
		const md = drive.files().find((f) => f.path === 'Lattice/Decks/d.md');
		drive.web().update(md?.id as string, lines('# A', '', '---', '', '# B (typed in Drive)'));
		// A polls and adopts first; B pulls A's adoption, its own copy of the edit and A's review record.
		await run(clock, a);
		const ra = await a.decks.review('d');
		expect(ra).toMatchObject({ deck: 'd', by: await a.vault.deviceId() });
		expect(ra?.before).toContain('# B\n');
		expect(ra?.after).toContain('# B (typed in Drive)');
		await clock.advance(61_000);
		await a.decks.promoteAll();
		for (let i = 0; i < 3; i++) await run(clock, a, b);
		expect((await b.decks.review('d'))?.by, 'B leaves the question to A').toBe(await a.vault.deviceId());
		// A answers: the record goes from A, from Drive, and from B.
		await a.decks.closeReview('d');
		for (let i = 0; i < 3; i++) await run(clock, a, b);
		expect(await a.decks.review('d')).toBeNull();
		expect(await b.decks.review('d')).toBeNull();
		expect(drive.files().filter((f) => f.path.startsWith('Lattice/.lattice/reviews/') && !f.trashed)).toEqual([]);
	});
});

describe('sync engine: a Library file a photo record still names (the checker on #4162)', () => {
	for (const keeps of [true, false]) {
		it(`a photo deleted on another device ${keeps ? 'that this one still lists comes back to Drive as record and file together' : 'that no record here names stays in the trash'}`, async () => {
			const drive = fakeDrive();
			const clock = manualClock();
			const lib: LibraryHooks = { publish: async () => {}, arrived: async () => {}, keeps: async (p) => (keeps ? [p, '.lattice/media/p.json'] : []) };
			const a = await device(drive, clock, 'a', { library: lib });
			a.engine.start();
			await a.vault.write('.lattice/media/p.json', '{"v":1,"id":"p"}');
			await a.vault.write('Library/Images/p.png', new Uint8Array([1, 2, 3]));
			await run(clock, a);
			// Another device deleted the photo: its record and its file went to Drive's trash.
			for (const path of ['Lattice/.lattice/media/p.json', 'Lattice/Library/Images/p.png']) drive.web().trash(drive.files().find((x) => x.path === path && !x.trashed)?.id as string);
			await run(clock, a);
			await run(clock, a);
			const live = (path: string) => drive.files().filter((x) => x.path === path && !x.trashed).length;
			// Record and file come back as a pair, or neither does.
			expect(live('Lattice/Library/Images/p.png')).toBe(keeps ? 1 : 0);
			expect(live('Lattice/.lattice/media/p.json')).toBe(keeps ? 1 : 0);
		});
	}
});

