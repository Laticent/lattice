// @vitest-environment node
/**
 * The sync engine over the fake Drive server (slice 6, design §6.3, §6.4 and §10's proof): two memory vaults are two
 * devices on one account, each with its own deck engine, on a controlled clock (HARD RULE #32). Backoff jitter and
 * the merge property test are seeded, and each seed is in its test's name.
 */
import { describe, expect, it, vi } from 'vitest';
import { DeckVault, PROMOTE_MS } from '../../components/studio/deck-vault';
import { DRIVE_FILE_SCOPE } from '../drive-auth/protocol';
import { TokenCore } from '../drive-auth/token-core';
import { type FakeDrive, fakeDrive } from '../vault/fake-drive.test-helper';
import { openMemoryVault } from '../vault/memory';
import type { VaultHandle } from '../vault/types';
import { BACKOFF_CAP_MS, backoffMs, seeded } from './drive-api';
import { ACTIVE_WINDOW_MS, COMPACT_AT, FORMAT, LEASE_PROP, type LibraryHooks, POLL_ACTIVE_MS, POLL_IDLE_MS, ROOT_SETTLE_MS, SyncEngine, WRITE_DEBOUNCE_MS } from './engine';
import { deckEngines, engines, manualClock, run, settle } from './engine.test-helper';
import { memoryStore } from './store';

type Dev = { name: string; vault: VaultHandle; decks: DeckVault; engine: SyncEngine; core: TokenCore };

async function device(drive: FakeDrive, clock: ReturnType<typeof manualClock>, name: string, opts: { seed?: number; bigBytes?: number; account?: string; library?: LibraryHooks; visible?: () => boolean } = {}): Promise<Dev> {
	// Seeded ids (#32): a device's id feeds its Yjs client ids, so a failing seed must replay with the same ones.
	let n = 0;
	const vault = await openMemoryVault({ randomId: () => `${name}-${String(++n).padStart(6, '0')}` });
	const visible = opts.visible ?? (() => true);
	const decks = new DeckVault({ vault, slot: 0, now: clock.now, timers: clock, hidden: () => !visible() });
	deckEngines.add(decks);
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
		visible,
		bigBytes: opts.bigBytes,
		library: opts.library,
	});
	engines.add(engine);
	return { name, vault, decks, engine, core };
}

/** Save `next` in a device's deck engine, from the text that device has now. */
async function edit(d: Dev, id: string, fn: (t: string) => string) {
	const base = (await d.decks.fullText(id)) ?? '';
	await d.decks.save(id, base, fn(base));
}

/** Both devices past the promotion window, every pending edit promoted, then three sync rounds: they converge. */
async function converge(clock: ReturnType<typeof manualClock>, a: Dev, b: Dev) {
	await clock.advance(61_000);
	await a.decks.promoteAll();
	await b.decks.promoteAll();
	for (let i = 0; i < 3; i++) await run(clock, a, b);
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
		expect(drive.files().some((f) => f.path === 'Feybon/Decks/q3.md')).toBe(true);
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
		expect(new TextDecoder().decode(drive.files().find((f) => f.path === 'Feybon/Decks/d.md')?.bytes ?? new Uint8Array())).toBe(want);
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
		const md = drive.files().find((f) => f.path === 'Feybon/Decks/d.md');
		expect(md?.appProperties.ls).toBeTruthy();
		drive.web().update(md?.id as string, 'alpha\r\nbeta\r\ngamma (typed in Drive)\r\n');
		// Both devices poll before either's adoption reaches the other.
		await run(clock, a, b);
		await converge(clock, a, b);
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
		expect(drive.files().find((f) => f.path === 'Feybon/Decks/gone.md')?.trashed).toBe(true);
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

	it('a deck edited offline after another device deleted it comes back even when its edit went up before the delete came down', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('back', '', 'y\n');
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b);
		drive.device('b').offline = true;
		await edit(b, 'back', (t) => `${t}kept\n`);
		await b.decks.promoteAll();
		await a.decks.remove('back');
		await run(clock, a);
		expect(drive.files().some((f) => f.path === 'Feybon/.feybon/deleted/back.json' && !f.trashed)).toBe(true);
		// B comes back online and sends its update file first (a write's cycle, no poll due), then pulls the tombstone:
		// nothing is unsent here by then, so only the tombstone's list of what A had seen can tell the edit is newer.
		drive.device('b').offline = false;
		(b.engine as unknown as { lastPollAt: number }).lastPollAt = clock.now();
		await b.engine.flush();
		await b.engine.idle();
		expect(drive.files().some((f) => /^Feybon\/\.feybon\/decks\/back\/updates\/b-/.test(f.path) && !f.trashed)).toBe(true);
		for (let i = 0; i < 3; i++) await run(clock, b, a);
		expect(await b.decks.readDeck('back')).toBe('y\nkept\n');
		expect(await a.decks.readDeck('back')).toBe('y\nkept\n');
		expect(drive.files().some((f) => f.path === 'Feybon/.feybon/deleted/back.json' && !f.trashed)).toBe(false);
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

	it('shows a trashed Feybon folder as a state, and recreates it on request', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.vault.write('Library/Images/p.png', new Uint8Array([1]));
		await run(clock, a);
		const root = drive.files().find((f) => f.path === 'Feybon');
		drive.web().trash(root?.id as string);
		await run(clock, a);
		expect(a.engine.status().phase).toBe('folder-missing');
		await a.engine.recreateFolder();
		await a.engine.idle();
		expect(a.engine.status().phase).toBe('synced');
		expect(drive.files().some((f) => f.path === 'Feybon/Library/Images/p.png' && !f.trashed)).toBe(true);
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
	const mdOf = (drive: FakeDrive) => drive.files().find((f) => f.path === 'Feybon/Decks/d.md' && !f.trashed);

	// The red team on S6c: a delete must stick. A device keeps a deleted deck only for an edit of its own that reached
	// Drive at or after the tombstone (Drive's clock on both), never for old files a compaction renamed, or a delete
	// push cut off midway. (A pull that failed after taking a tombstone cannot misread it: no await sits between taking
	// it and applying it, and this device's own tombstones are a record of their own, `ownTombs`.)
	it('a deck compacted and then deleted on one device stays deleted on a device that slept through both', async () => {
		const { clock, a, b } = await pair(lines('# Deck'));
		b.engine.stop();
		for (let i = 0; i < COMPACT_AT + 2; i++) {
			await edit(a, 'd', (t) => `${t}a${i}\n`);
			await a.decks.promoteAll();
			await run(clock, a);
		}
		await run(clock, a);
		await a.decks.remove('d');
		await run(clock, a);
		b.engine.start();
		for (let i = 0; i < 3; i++) await run(clock, b, a);
		expect(await b.decks.readDeck('d')).toBeNull();
		expect(await a.decks.readDeck('d')).toBeNull();
	});

	it('a delete push cut off midway sends the tombstone first, so no device sends the deck back', async () => {
		const { drive, clock, a, b } = await pair(lines('bye'));
		await clock.advance(ROOT_SETTLE_MS + 60_000); // a settled root: the only search left is the tombstone folder's
		await run(clock, a, b);
		await a.decks.remove('d');
		// The tombstone's folder lookup fails once: the push stops there. Before S6c's review the doc files were already
		// in the trash by then, and B read them as gone with no tombstone and sent them back.
		const f = drive.fault({ device: 'a', method: 'GET', path: /q=/, status: 400, times: 1 });
		await run(clock, a);
		expect(f.hits).toBe(1);
		await run(clock, a);
		for (let i = 0; i < 3; i++) await run(clock, b, a);
		expect(await b.decks.readDeck('d')).toBeNull();
		expect(await a.decks.readDeck('d')).toBeNull();
	});

	it('adopts two plain-LF edits made in Drive in a row, each once, on both devices', async () => {
		const { drive, clock, a, b } = await pair(lines('alpha', 'beta'));
		const id = mdOf(drive)?.id as string;
		drive.web().update(id, lines('alpha', 'beta', 'gamma'));
		await run(clock, a, b);
		// Before either device has re-stamped deck.md (the adoption waits in a pending file), a second edit.
		drive.web().update(id, lines('alpha', 'beta', 'gamma', 'delta'));
		await run(clock, a, b);
		await converge(clock, a, b);
		const want = lines('alpha', 'beta', 'gamma', 'delta');
		expect(await a.decks.readDeck('d')).toBe(want);
		expect(await b.decks.readDeck('d')).toBe(want);
		expect(new TextDecoder().decode(mdOf(drive)?.bytes ?? new Uint8Array())).toBe(want);
		// Re-stamped: the next outside edit chains from here.
		expect(mdOf(drive)?.appProperties.ls).toBe(await sha(want));
	});

	it('a save that lands while the push reads deck.md never sends it under a stale stamp: the other device keeps each line once', async () => {
		const { drive, clock, a, b } = await pair(lines('one'));
		await edit(a, 'd', (t) => `${t}two\n`);
		await a.decks.promoteAll();
		// The push lists deck.md, checks it against the stamp, then reads its bytes. A save lands just before that read
		// (the person typing while a cycle runs). Forced here so the interleaving is the same on every run (HARD RULE #32).
		const vault = a.vault as unknown as { read: (p: string) => Promise<unknown> };
		const read = vault.read.bind(a.vault);
		let raced = false;
		vault.read = async (p) => {
			if (!raced && p === 'Decks/d.md' && new Error().stack?.includes('pushOne')) {
				raced = true;
				await edit(a, 'd', (t) => `${t}three\n`);
			}
			return read(p);
		};
		await run(clock, a);
		expect(raced, 'the save landed inside the push').toBe(true);
		const md = mdOf(drive);
		// Whatever bytes went up, the stamp they carry names those bytes: a device that pulls them never takes Feybon's own
		// write for an edit made outside it.
		expect(md?.appProperties.ls).toBe(await sha(new TextDecoder().decode(md?.bytes ?? new Uint8Array())));
		// And the new text waits: its edit is still only in a pending file, so deck.md goes up once the update file can.
		expect(new TextDecoder().decode(md?.bytes ?? new Uint8Array())).not.toContain('three');
		await run(clock, b);
		await converge(clock, a, b);
		const want = lines('one', 'two', 'three');
		expect(await b.decks.fullText('d')).toBe(want);
		expect(await a.decks.fullText('d')).toBe(want);
		expect(new TextDecoder().decode(mdOf(drive)?.bytes ?? new Uint8Array())).toBe(want);
	});

	it('a deck.md trashed or moved out of Feybon/ in Drive deletes nothing; it comes back from the doc', async () => {
		const { drive, clock, a, b } = await pair(lines('keep me'));
		drive.web().trash(mdOf(drive)?.id as string);
		await run(clock, a, b);
		await run(clock, a, b);
		expect(await a.decks.readDeck('d')).toBe(lines('keep me'));
		expect(await b.decks.readDeck('d')).toBe(lines('keep me'));
		expect(new TextDecoder().decode(mdOf(drive)?.bytes ?? new Uint8Array())).toBe(lines('keep me'));
	});

	it('a .feybon/ folder trashed in Drive deletes nothing here, and goes up again', async () => {
		const { drive, clock, a, b } = await pair(lines('doc files'));
		const meta = drive.files().find((f) => f.path === 'Feybon/.feybon');
		drive.web().trash(meta?.id as string);
		await run(clock, a, b);
		await run(clock, a, b);
		expect(await a.decks.fullText('d')).toBe(lines('doc files'));
		expect(await b.decks.fullText('d')).toBe(lines('doc files'));
		expect(drive.files().some((f) => /^Feybon\/\.feybon\/decks\/d\/base-/.test(f.path) && !f.trashed)).toBe(true);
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
		drive.web().trash(drive.files().find((f) => f.path === 'Feybon/Decks')?.id as string);
		await run(clock, a, b);
		await a.decks.save('fresh', '', 'new deck\n');
		await a.decks.promoteAll();
		for (let i = 0; i < 2; i++) await run(clock, a, b);
		expect(await a.decks.readDeck('fresh')).toBe('new deck\n');
		expect(await b.decks.readDeck('fresh')).toBe('new deck\n');
		expect(await a.decks.readDeck('d')).toBe(lines('old'));
		expect(drive.files().some((f) => f.path === 'Feybon/Decks/fresh.md' && !f.trashed)).toBe(true);
	});

	it('a deck deleted in Feybon is deleted on the other device through its tombstone', async () => {
		const { drive, clock, a, b } = await pair(lines('bye'));
		await a.decks.remove('d');
		await run(clock, a);
		expect(drive.files().some((f) => f.path === 'Feybon/.feybon/deleted/d.json' && !f.trashed)).toBe(true);
		await run(clock, b);
		expect(await b.decks.readDeck('d')).toBeNull();
		// A deck made again with that id clears its tombstone.
		await a.decks.save('d', '', 'again\n');
		await a.decks.promoteAll();
		await run(clock, a);
		expect(drive.files().some((f) => f.path === 'Feybon/.feybon/deleted/d.json' && !f.trashed)).toBe(false);
		await run(clock, b);
		expect(await b.decks.readDeck('d')).toBe('again\n');
	});

	/** Bring a deleted deck back from the vault's Trash, as a Trash list will: deck.md first, so a deck made again at that
	 *  id refuses the whole restore (`exists`) before any old doc file lands in its folder; then every doc file its delete
	 *  put in the Trash (bookkeeping removes erase, so nothing else there has a `purgeAt`). */
	async function restoreDeck(d: Dev, id: string) {
		await d.vault.restore(`Decks/${id}.md`);
		const all = await d.vault.list(`.feybon/decks/${id}`, { recursive: true, tombstones: true });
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
		expect(drive.files().some((f) => f.path === 'Feybon/.feybon/deleted/d.json' && !f.trashed)).toBe(false);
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
		const inTrash = async () => (await a.vault.list('.feybon/decks/d', { recursive: true, tombstones: true })).filter((e) => e.purgeAt !== undefined).map((e) => e.path);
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

	it('stops at a Drive folder a newer Feybon marked, touching nothing', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		drive.web().create({ name: 'Feybon', mimeType: 'application/vnd.google-apps.folder', appProperties: { feybonRoot: '1', feybonFormat: String(FORMAT + 1) } });
		const root = drive.files().find((f) => f.path === 'Feybon');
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
	it('polls every 10 s while used, every 5 minutes when idle, never while hidden; writes neither add polls nor delay them', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		let visible = true;
		(a.engine as unknown as { visible: () => boolean }).visible = () => visible;
		a.engine.start();
		await run(clock, a);
		const polls = () => drive.calls.filter((c) => c.kind === 'changes').length;
		const p0 = polls();
		await clock.advance(POLL_ACTIVE_MS * 6); // used just now: 10 s
		const active = polls() - p0;
		expect(active).toBeGreaterThanOrEqual(5);
		expect(active).toBeLessThanOrEqual(7);
		await clock.advance(ACTIVE_WINDOW_MS + POLL_IDLE_MS); // idle past 5 minutes: every 5 minutes
		const p1 = polls();
		await clock.advance(POLL_IDLE_MS * 3);
		expect(polls() - p1).toBe(3);
		visible = false;
		a.engine.onVisibility();
		await a.engine.idle();
		const p2 = polls();
		await clock.advance(POLL_IDLE_MS * 6);
		expect(polls()).toBe(p2);
		visible = true;
		a.engine.onVisibility();
		await clock.advance(0);
		await a.engine.idle();
		expect(polls()).toBe(p2 + 1);
		// Three writes inside the debounce make one cycle, which polls only because a poll is due (the last one is old for
		// the active pace the writes set).
		await clock.advance(POLL_ACTIVE_MS + 1);
		const c0 = polls();
		await a.vault.write('Library/Images/1.png', new Uint8Array([1]));
		await clock.advance(500);
		await a.vault.write('Library/Images/2.png', new Uint8Array([2]));
		await clock.advance(500);
		await a.vault.write('Library/Images/3.png', new Uint8Array([3]));
		await clock.advance(WRITE_DEBOUNCE_MS + 10);
		await a.engine.idle();
		expect(polls()).toBe(c0 + 1);
		expect(['1', '2', '3'].every((n) => drive.files().some((f) => f.path === `Feybon/Library/Images/${n}.png`))).toBe(true);
		// A write right after a poll goes up without one (§6.3, quota).
		const c1 = polls();
		await a.vault.write('Library/Images/4.png', new Uint8Array([4]));
		await clock.advance(WRITE_DEBOUNCE_MS + 10);
		await a.engine.idle();
		expect(polls()).toBe(c1);
		expect(drive.files().some((f) => f.path === 'Feybon/Library/Images/4.png')).toBe(true);
		// A write every 2 s for a minute: still a poll every 10 s, so a device that types keeps hearing the others (S6c).
		// Before S6c each write's cycle pushed the timed poll back, and a device that typed polled only every 30 s.
		const c2 = polls();
		for (let i = 0; i < 30; i++) {
			await a.vault.write(`Library/Images/w${i}.png`, new Uint8Array([i]));
			a.engine.noteActivity();
			await clock.advance(2_000);
		}
		const typing = polls() - c2;
		expect(typing).toBeGreaterThanOrEqual(5);
		expect(typing).toBeLessThanOrEqual(7);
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
		expect(drive.files().some((f) => f.path === 'Feybon/Library/Images/x.png')).toBe(true);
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
		const copies = drive.files().filter((f) => f.path === 'Feybon/Library/Images/x.png' && !f.trashed);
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
		// Reported in the PR body and the README Measured table (#19). The design's range was 150 to about 400 units a
		// minute (§6.3); S6c's 10 s poll and 4 s promotion raised it: 18,860 before, about 61,000 after (measured 2026-12-14).
		console.log(`quota units, one hour of editing, one device: ${hour}`, by);
		expect(hour).toBeLessThanOrEqual(1_100 * 60);
		expect((await a.decks.readDeck('d'))?.endsWith('line 119\n')).toBe(true);
	});
});

describe('sync engine: the recovery point (S6c)', () => {
	const ups = (drive: FakeDrive, id = 'd') => drive.files().filter((f) => f.path.startsWith(`Feybon/.feybon/decks/${id}/updates/`) && !f.trashed);
	/** Every update file of `id` in Drive, merged: what a device that pulls now would hold. */
	const inDrive = async (drive: FakeDrive, id = 'd') => {
		const { deckDoc, applyUpdate, docText } = await import('../vault/deck-doc');
		const doc = deckDoc(1);
		for (const f of drive.files().filter((x) => x.path.startsWith(`Feybon/.feybon/decks/${id}/`) && /\.yjsu?$/.test(x.path) && !x.trashed)) if (f.bytes) applyUpdate(doc, f.bytes);
		return docText(doc);
	};

	it('sends an edit to Drive within 5 s of its save while the tab is active, and Synced stops at the save', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.decks.save('d', '', 'start\n');
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a);
		expect(a.engine.status().phase).toBe('synced');
		const before = ups(drive).length;
		await edit(a, 'd', (t) => `${t}typed\n`);
		a.engine.noteActivity();
		const saved = clock.now();
		expect(a.engine.status().phase, 'Synced stops the moment an edit waits here').toBe('syncing');
		// Time moves in steps of 100 ms: the edit is in Drive within 5 s, and not a step after it got there.
		let at = -1;
		for (let t = 0; t <= 5_000 && at < 0; t += 100) {
			await clock.advance(100);
			if ((await inDrive(drive)).includes('typed')) at = clock.now() - saved;
		}
		console.log(`an edit reached Drive ${at} ms after its save (fake clock)`);
		expect(at).toBeGreaterThan(0);
		expect(at).toBeLessThanOrEqual(5_000);
		expect(ups(drive).length).toBe(before + 1);
		await a.engine.idle();
		expect(a.engine.status().savedAt).toBeGreaterThanOrEqual(saved);
	});

	it('another device sees an edit within 15 s of its save, without a focus or a reload', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', 'start\n');
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a, b);
		await run(clock, b);
		expect(await b.decks.readDeck('d')).toBe('start\n');
		const seen: number[] = [];
		for (let round = 0; round < 6; round++) {
			// Each round starts at another point of B's poll cycle, so the worst case is in the sample.
			await clock.advance(1_700 * round);
			a.engine.noteActivity();
			b.engine.noteActivity();
			await edit(a, 'd', (t) => `${t}r${round}\n`);
			const saved = clock.now();
			let at = -1;
			for (let t = 0; t <= 20_000 && at < 0; t += 250) {
				await clock.advance(250);
				if ((await b.decks.readDeck('d'))?.includes(`r${round}\n`)) at = clock.now() - saved;
			}
			seen.push(at);
		}
		console.log(`another device saw each edit after (ms, fake clock): ${seen.join(', ')}`);
		for (const at of seen) {
			expect(at).toBeGreaterThan(0);
			expect(at).toBeLessThanOrEqual(15_000);
		}
	});

	// #4314, the owner's "A′+4" (command center event 260d038e-c9df-4e9d-9609-81b2288d53e9, 2026-12-18), which changes
	// #4203's "sent on leave": a hidden page starts no promotion and no push, since iOS freezes or tears it down mid-write and the
	// next Studio page hung on that write. It holds its edits, and sends them at once when it is shown again.
	it('a hidden tab holds its edits and starts nothing; shown again, it sends them at once, without waiting for the promotion', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		let visible = true;
		const a = await device(drive, clock, 'a', { visible: () => visible });
		a.engine.start();
		await a.decks.save('d', '', 'start\n');
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a);
		// One edit is promoted just before the tab hides, so its push is armed (the 1 s debounce) as the tab hides;
		// the other is still in the pending file.
		await edit(a, 'd', (t) => `${t}promoted before hide\n`);
		await clock.advance(PROMOTE_MS);
		await settle();
		await edit(a, 'd', (t) => `${t}pending at hide\n`);
		visible = false;
		const promote = vi.spyOn(a.decks, 'promoteAll');
		await a.engine.onVisibility();
		await a.engine.idle();
		// Hidden: no push (the armed debounce is dropped), no promotion, no poll.
		const polls = drive.calls.filter((c) => c.kind === 'changes').length;
		await clock.advance(POLL_IDLE_MS);
		await settle();
		expect(promote).not.toHaveBeenCalled();
		const held = await inDrive(drive);
		expect(held).not.toContain('promoted before hide');
		expect(held).not.toContain('pending at hide');
		expect(drive.calls.filter((c) => c.kind === 'changes').length).toBe(polls);
		// Shown again: the held edits are promoted and go up now, with no promotion wait.
		visible = true;
		await a.engine.onVisibility();
		await a.engine.idle();
		expect(promote).toHaveBeenCalled();
		const sent = await inDrive(drive);
		expect(sent).toContain('promoted before hide');
		expect(sent).toContain('pending at hide');
		promote.mockRestore();
	});

	// #4314: the tab that syncs is hidden and the last visible tab hides too, with no visibility event reaching the engine.
	// A push armed while a tab was visible (the 1 s debounce) and the armed poll start nothing; the next show sends it.
	it('a push or poll armed while a tab was visible starts nothing once no tab is: the next show sends the edit', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		let visible = true;
		let pageHidden = false;
		const a = await device(drive, clock, 'a', { visible: () => visible });
		(a.decks as unknown as { hidden: () => boolean }).hidden = () => pageHidden;
		a.engine.start();
		await a.decks.save('d', '', 'start\n');
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a);
		await edit(a, 'd', (t) => `${t}armed while visible\n`);
		await clock.advance(PROMOTE_MS); // promoted: the push is armed
		await settle();
		visible = false; // the peer that kept the tab that syncs going hid; this page was already hidden
		pageHidden = true;
		const polls = drive.calls.filter((c) => c.kind === 'changes').length;
		await clock.advance(WRITE_DEBOUNCE_MS + POLL_IDLE_MS);
		await settle();
		expect(await inDrive(drive)).not.toContain('armed while visible');
		expect(drive.calls.filter((c) => c.kind === 'changes').length).toBe(polls);
		visible = true;
		pageHidden = false;
		await a.engine.onVisibility();
		await a.engine.idle();
		expect(await inDrive(drive)).toContain('armed while visible');
	});

	// #4314: a hidden page starts no promotion. A promotion takes the vault's next sequence number, a readwrite on the
	// vault index's `meta`, which a page frozen or torn down mid-write never finished.
	it('a hidden page promotes nothing: the promotion timer and a due save wait, and the page\'s return promotes', async () => {
		const clock = manualClock();
		const vault = await openMemoryVault({ randomId: (() => { let n = 0; return () => `h-${String(++n).padStart(6, '0')}`; })() });
		let hidden = false;
		const decks = new DeckVault({ vault, slot: 0, now: clock.now, timers: clock, hidden: () => hidden });
		deckEngines.add(decks);
		await decks.warm();
		let seqs = 0;
		const nextSeq = vault.nextSeq.bind(vault);
		vault.nextSeq = () => {
			seqs++;
			return nextSeq();
		};
		await decks.save('d', '', 'start\n');
		hidden = true;
		await clock.advance(PROMOTE_MS * 2);
		await decks.save('d', 'start\n', 'start\nmore\n');
		await clock.advance(PROMOTE_MS * 2);
		await decks.promoteAll(); // a caller that asks anyway (the tab that syncs, on another tab's beat) gets nothing
		expect(seqs).toBe(0);
		hidden = false;
		await decks.promoteAll();
		expect(seqs).toBeGreaterThan(0);
	});

	it('"Saved to Drive at" moves only when Drive holds every edit: not while another tab\'s edit waits, nor while paused', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		expect(a.engine.status().savedAt).toBeNull();
		await a.decks.save('d', '', 'start\n');
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a);
		expect(a.engine.status().savedAt).toBeGreaterThan(0);
		// With nothing waiting, each poll moves the point: Drive held everything then too.
		await clock.advance(30_000);
		const t1 = a.engine.status().savedAt as number;
		expect(t1).toBeGreaterThanOrEqual(clock.now() - POLL_ACTIVE_MS);
		// Another tab of this browser holds an edit in its own pending file: its age is unknown here, so the point stays.
		await a.vault.write('.feybon/decks/d/pending/other-7.yjsu', new Uint8Array([0]));
		await clock.advance(30_000);
		await run(clock, a);
		expect(a.engine.status().savedAt).toBe(t1);
		await a.vault.remove('.feybon/decks/d/pending/other-7.yjsu');
		await run(clock, a);
		const t2 = a.engine.status().savedAt as number;
		expect(t2).toBeGreaterThan(t1);
		// Paused (the sign-in lapsed): an edit made now is not in Drive, and the point stays where it was.
		(a.engine as unknown as { d: { token: () => Promise<unknown> } }).d.token = async () => ({ valid: false });
		await clock.advance(30_000);
		await edit(a, 'd', (t) => `${t}while paused\n`);
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a);
		expect(a.engine.status().phase).toBe('paused');
		expect(a.engine.status().savedAt).toBe(t2);
		// The store keeps it, so a restart starts from it.
		expect((await (a.engine as unknown as { d: { store: { get(x: string): Promise<{ savedAt?: number } | null> } } }).d.store.get(drive.permissionId('me')))?.savedAt).toBe(t2);
	});

	const CLOSE_SEEDS = (process.env.S6C_SEEDS ?? '5,17,29,43,61,79').split(',').map(Number);
	it('"Saved to Drive at" stays put when another tab writes an update file while a push runs (after its journal read)', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.decks.save('d', '', 'start\n');
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a);
		await clock.advance(30_000);
		const t1 = a.engine.status().savedAt as number;
		// Another tab's promotion lands right after this push read the journal: too late to be sent in it.
		const vault = a.vault as unknown as { journal: (seq: number) => Promise<unknown> };
		const journal = vault.journal.bind(a.vault);
		let once = true;
		vault.journal = async (seq) => {
			const recs = await journal(seq);
			if (once) {
				once = false;
				await a.vault.write('.feybon/decks/d/updates/other-0000000099.yjsu', new Uint8Array([0]));
			}
			return recs;
		};
		await clock.advance(POLL_ACTIVE_MS); // this cycle's cut is past t1: only the guard keeps the point at t1
		await a.engine.idle();
		await a.engine.idle();
		expect(drive.files().some((f) => f.path.endsWith('/other-0000000099.yjsu'))).toBe(false);
		expect(once).toBe(false);
		expect(a.engine.status().savedAt).toBe(t1);
		const stuck = t1;
		// The next cycle sends it, and the point moves on.
		await run(clock, a);
		expect(drive.files().some((f) => f.path.endsWith('/other-0000000099.yjsu'))).toBe(true);
		expect(a.engine.status().savedAt).toBeGreaterThan(stuck as number);
	});

	for (const seed of CLOSE_SEEDS) {
		it(`no edit is lost when a tab closes at any point: each saved edit is in Drive once after the next start (seed ${seed})`, async () => {
			const rand = seeded(seed);
			const drive = fakeDrive();
			const clock = manualClock();
			let n = 0;
			const vault = await openMemoryVault({ randomId: () => `a-${String(++n).padStart(6, '0')}` });
			const store = memoryStore();
			const dev = drive.device('a');
			const core = new TokenCore((u, i) => dev.fetch(u, i), clock.now);
			core.adopt(drive.token('me', 400 * 24 * 3600_000), 30 * 24 * 3600, DRIVE_FILE_SCOPE, null);
			await core.profile({ photo: false });
			/**
			 * One tab: its deck engine and sync engine over handles that count every write (vault writes, removes, moves, seq,
			 * the engine's store, each Drive call). A close after the K-th lands between any two writes of whatever the tab is
			 * doing (a save, a promotion, a pull, a push), and a Drive call can be cut after Drive did the work, its reply
			 * lost. Counting writes, not turns of the event loop, makes each seed replay exactly (HARD RULE #32).
			 */
			const open = () => {
				const tab = { dead: false, left: Number.POSITIVE_INFINITY, after: false };
				const guard = <T>(fn: () => Promise<T>, drive = false): Promise<T> => {
					if (tab.dead) return Promise.reject(new Error('tab closed'));
					if (--tab.left > 0) return fn();
					tab.dead = true;
					if (drive && tab.after) return fn().then(() => Promise.reject(new Error('tab closed: the reply was lost')));
					return Promise.reject(new Error('tab closed'));
				};
				const tv = new Proxy(vault, {
					get(target, key, recv) {
						const v = Reflect.get(target, key, recv);
						if (typeof v !== 'function') return v;
						if (key === 'write' || key === 'remove' || key === 'move' || key === 'nextSeq' || key === 'trimJournal') return (...args: unknown[]) => guard(() => v.apply(target, args));
						return v.bind(target);
					},
				}) as typeof vault;
				const decks = new DeckVault({ vault: tv, slot: 0, now: clock.now, timers: clock });
				const engine = new SyncEngine({
					vault: tv,
					call: (p, i) => guard(() => core.drive(p, i), true),
					token: async () => core.status(),
					store: { get: (x) => store.get(x), put: (st) => guard(() => store.put(st)), clear: (x) => store.clear(x) },
					decks: decks.syncHooks(),
					clock,
					seed,
					visible: () => true,
				});
				engines.add(engine);
				deckEngines.add(decks);
				engine.start();
				return { tab, decks, engine };
			};
			const dev0 = (t: ReturnType<typeof open>) => ({ name: 'a', vault, decks: t.decks, engine: t.engine, core });
			let t = open();
			await t.decks.save('d', '', 'seed\n');
			await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
			await run(clock, dev0(t));
			const kept: string[] = [];
			const maybe: string[] = [];
			let closes = 0;
			for (let step = 0; step < 30; step++) {
				const tok = `s${seed}-${step}`;
				const closing = rand() < 0.3;
				if (closing) {
					t.tab.left = 1 + Math.floor(rand() * 24);
					t.tab.after = rand() < 0.5;
				}
				const ok = await (async () => {
					const base = (await t.decks.fullText('d')) ?? '';
					await t.decks.save('d', base, `${base}${tok}\n`);
				})().then(
					() => true,
					() => false,
				);
				// A save that returned wrote its pending file: it must survive. One the close cut off may or may not have.
				(ok ? kept : maybe).push(tok);
				// Time moves: promotions and cycles run, and a close still counting down lands inside one of them.
				await clock.advance(Math.floor(rand() * 8_000));
				if (closing) {
					t.tab.dead = true;
					t.engine.stop();
					engines.delete(t.engine);
					deckEngines.delete(t.decks);
					closes++;
					t = open(); // the next start: the same vault, store and slot, so it adopts what the closed tab left
				}
			}
			await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
			for (let i = 0; i < 3; i++) await run(clock, dev0(t));
			const text = await inDrive(drive);
			const lines = text.split('\n');
			console.log(`seed ${seed}: ${closes} closes, ${kept.length} saves returned, ${maybe.length} cut off`);
			expect(closes).toBeGreaterThan(0);
			for (const tok of kept) expect(lines.filter((l) => l === tok).length, `${tok} once in Drive (seed ${seed})`).toBe(1);
			for (const tok of maybe) expect(lines.filter((l) => l === tok).length, `${tok} at most once (seed ${seed})`).toBeLessThanOrEqual(1);
			expect(lines.filter((l) => l === 'seed').length).toBe(1);
			// And the vault agrees with Drive: what the person sees here is what Drive holds.
			expect(await t.decks.fullText('d')).toBe(text);
		});
	}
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
		// Before S6c: 10,900 (one update file a minute, a 60 s poll). After: about 112,000, a 10 s poll (600 a minute) and an
		// update file every 4 s while typing, each later trashed by a compaction (README, Measured).
		expect(hour).toBeLessThanOrEqual(2_000 * 60);
		expect((await a.decks.fullText('d'))?.includes(`w${n - 1}\n`)).toBe(true);
		// Once typing stops, deck.md reaches Drive with the last update file.
		await clock.advance(POLL_ACTIVE_MS * 2 + 1_000);
		await run(clock, a);
		const md = drive.files().find((f) => f.path === 'Feybon/Decks/d.md');
		expect(new TextDecoder().decode(md?.bytes ?? new Uint8Array()).endsWith(`w${n - 1}\n`)).toBe(true);
		expect(a.engine.status().phase).toBe('synced');
	}, 120_000);
});

describe('sync engine: the cost of watching (S6c)', () => {
	it('measures an hour with the Studio open and used but no edit: the price of seeing another device in 10 to 15 s', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await a.decks.save('d', '', 'start\n');
		await clock.advance(PROMOTE_MS + WRITE_DEBOUNCE_MS);
		await run(clock, a);
		await clock.advance(ROOT_SETTLE_MS); // a settled root: no root checks in the hour
		const u0 = drive.units();
		const calls0 = drive.calls.length ? drive.calls[drive.calls.length - 1].seq : 0;
		for (let m = 0; m < 60; m++) {
			a.engine.noteActivity();
			await clock.advance(60_000);
		}
		const hour = drive.units() - u0;
		const by: Record<string, number> = {};
		for (const c of drive.calls) if (c.seq > calls0) by[c.kind] = (by[c.kind] ?? 0) + c.units;
		console.log(`quota units, one hour open and used, no edit, one device: ${hour}`, by);
		// 360 polls at 100: 36,000 (before S6c, 60 polls: 6,000).
		expect(hour).toBe((60 * 60_000 / POLL_ACTIVE_MS) * 100);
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

const docFiles = (drive: FakeDrive, id: string) => drive.files().filter((f) => !f.trashed && f.path.startsWith(`Feybon/.feybon/decks/${id}/`) && /\.yjsu?$/.test(f.path));
const localDocFiles = async (d: Dev, id: string) => (await d.vault.list(`.feybon/decks/${id}`, { recursive: true })).filter((e) => !e.deleted && /\/(base-[0-9a-f]+\.yjs|updates\/[^/]+\.yjsu)$/.test(e.path)).map((e) => e.path);

/** `n` edits on `d`, each its own update file (a minute apart), synced as it goes. */
async function editMany(clock: ReturnType<typeof manualClock>, d: Dev, id: string, n: number, tag: string, ...others: Dev[]) {
	for (let i = 0; i < n; i++) {
		await edit(d, id, (t) => `${t}${tag}${i}\n`);
		await clock.advance(61_000);
		await d.decks.promoteAll();
		await run(clock, d, ...others);
	}
}

describe('sync engine: compaction (§6.4, the follow-on slice)', () => {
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
		expect((await localDocFiles(b, 'd')).sort()).toEqual(inDrive.map((f) => f.path.replace(/^Feybon\//, '')).sort());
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
		const folder = drive.files().find((f) => f.path === 'Feybon/.feybon/decks/d');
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
		const root = drive.files().find((f) => f.path === 'Feybon');
		// The folder as a v1 device left it.
		await x.core.drive(`/drive/v3/files/${root?.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appProperties: { feybonFormat: '1' } }) });
		await editMany(clock, a, 'd', COMPACT_AT + 2, 'a');
		await run(clock, a);
		expect(docFiles(drive, 'd').length).toBeLessThan(COMPACT_AT / 2);
		expect(drive.files().find((f) => f.path === 'Feybon')?.appProperties.feybonFormat).toBe(String(FORMAT));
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
		drive.web().create({ name: 'Feybon', mimeType: 'application/vnd.google-apps.folder', appProperties: { feybonRoot: '1', feybonFormat: '1' } });
		const root = drive.files().find((f) => f.path === 'Feybon');
		drive.web().grant(root?.id as string);
		const a = await device(drive, clock, 'a');
		a.engine.start();
		await run(clock, a);
		expect(a.engine.status().phase).toBe('synced');
		expect(drive.files().find((f) => f.path === 'Feybon')?.appProperties.feybonFormat).toBe(String(FORMAT));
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
		await a.vault.write('.feybon/media/p1.json', JSON.stringify({ v: 1, id: 'p1' }));
		await a.vault.write('Library/Images/p1.png', new Uint8Array(10));
		await a.vault.write('.feybon/media/p2.json', JSON.stringify({ v: 1, id: 'p2' }));
		await a.vault.write('Library/Images/p2.png', new Uint8Array(5000));
		await run(clock, a);
		expect(order[0]).toBe('publish');
		expect(drive.calls.slice(pull).findIndex((c) => c.device === 'a'), 'publish ran before any Drive call of the cycle').toBeGreaterThanOrEqual(0);
		b.engine.start();
		await run(clock, b);
		expect(heard.flat().sort()).toEqual(['.feybon/media/p1.json', '.feybon/media/p2.json', 'Library/Images/p1.png', 'Library/Images/p2.png']);
		expect(await (await b.vault.read('.feybon/media/p2.json')).text()).toContain('"p2"');
		// The big one stayed in Drive, counted as remote-only, until something fetches it.
		await expect(b.vault.read('Library/Images/p2.png')).rejects.toThrow();
		expect(b.engine.status().remoteOnly).toBe(1);
		expect((await b.engine.fetchRemote('Library/Images/p2.png'))?.bytes).toBe(5000);
		expect(b.engine.status().remoteOnly).toBe(0);
	});
});

describe('sync engine: the review of an outside edit (§6.4, §7; the follow-on slice)', () => {
	/** Two devices, a deck both hold, and what the tests below do to it. */
	const twoDevices = async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		const { d } = a.engine as unknown as { d: ConstructorParameters<typeof SyncEngine>[0] };
		// The last state A saved before its question went up.
		let before: Parameters<typeof d.store.put>[0] | null = null;
		const { put } = d.store;
		let closed = false;
		d.store.put = async (st) => {
			if (closed) throw new Error('the tab is closed');
			if (!st.files['.feybon/reviews/d.json']) before = structuredClone(st);
			await put(st);
		};
		a.engine.start();
		b.engine.start();
		await a.decks.save('d', '', lines('# A', '', '---', '', '# B'));
		await a.decks.promoteAll();
		await run(clock, a, b);
		await run(clock, b, a);
		/** The question's file in Drive. */
		const question = () => drive.files().find((f) => f.path.startsWith('Feybon/.feybon/reviews/') && !f.trashed);
		return {
			question,
			drive,
			clock,
			a,
			b,
			/** An edit made in Drive that `dev` takes in first: the other device is away meanwhile. */
			async outsideEdit(dev: Dev, text: string) {
				const md = drive.files().find((f) => f.path === 'Feybon/Decks/d.md');
				drive.web().update(md?.id as string, lines('# A', '', '---', '', text));
				const other = drive.device(dev.name === 'a' ? 'b' : 'a');
				const was = other.offline;
				other.offline = true;
				await run(clock, dev);
				other.offline = was;
			},
			/** B takes in the edit and sends the deck up as its own, so A never reads the edit from Drive itself. */
			async bTakes(text: string) {
				await this.outsideEdit(b, text);
				await clock.advance(61_000);
				await b.decks.promoteAll();
				for (let i = 0; i < 2; i++) await run(clock, b);
				expect(await b.decks.review('d'), "B added the edit to A's question").toMatchObject({ by: await a.vault.deviceId(), after: expect.stringContaining(text) });
			},
			/** A's tab closes with its question in Drive and that upload not saved. */
			async closeTab() {
				a.engine.stop();
				if (!before) throw new Error('A saved no state before its question went up');
				await put(before);
			},
			/** A's tab closes at once when it next removes a file: it removes and saves nothing after that. */
			closeAtRemoval() {
				const { remove } = a.vault;
				const spy = vi.spyOn(a.vault, 'remove').mockImplementation(async (...args) => {
					if (closed) throw new Error('the tab is closed');
					await remove(...args);
					closed = true;
					a.engine.stop();
				});
				return () => spy.mockRestore();
			},
			/** A opens again, in a new tab over the same vault. */
			reopen(): Dev {
				closed = false;
				const engine = new SyncEngine(d);
				engines.add(engine);
				engine.start();
				return { ...a, engine };
			},
		};
	};

	it('the device that adopts first asks; the other keeps its claim; an answer closes the question on both', async () => {
		const t = await twoDevices();
		const { a, b, clock } = t;
		// A polls and adopts first; B pulls A's adoption, its own copy of the edit and A's review record.
		await t.outsideEdit(a, '# B (typed in Drive)');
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
		expect(t.question()).toBeUndefined();
	});

	it('an answer stays answered when the tab was closed before the sync noted that the question had gone up', async () => {
		const t = await twoDevices();
		const { a, b, clock } = t;
		await t.outsideEdit(a, '# B (typed in Drive)');
		expect(t.question(), 'the question is in Drive').toBeDefined();
		await t.closeTab();
		await a.decks.closeReview('d');
		const again = t.reopen();
		for (let i = 0; i < 3; i++) await run(clock, again, b);
		expect(await a.decks.review('d'), 'A is not asked again').toBeNull();
		expect(t.question(), 'the answered question left Drive').toBeUndefined();
		// A later outside edit asks a new question, and one the other device asks still arrives, over this device's own answers.
		await t.outsideEdit(again, '# B (typed again)');
		expect((await a.decks.review('d'))?.by).toBe(await a.vault.deviceId());
		await a.decks.closeReview('d');
		for (let i = 0; i < 3; i++) await run(clock, again, b);
		await t.outsideEdit(b, '# B (typed for the other device)');
		for (let i = 0; i < 2; i++) await run(clock, b, again);
		expect((await a.decks.review('d'))?.by, 'the question B asks is here').toBe(await b.vault.deviceId());
	});

	it('an answer closes only the question it answered, not one another device has added a later edit to', async () => {
		const t = await twoDevices();
		const { a, b, clock } = t;
		await t.outsideEdit(a, '# B (edit one)');
		for (let i = 0; i < 2; i++) await run(clock, a, b);
		expect(await b.decks.review('d'), 'B holds the question').not.toBeNull();
		await t.closeTab();
		await t.bTakes('# B (edit two)');
		await a.decks.closeReview('d');
		const again = t.reopen();
		for (let i = 0; i < 3; i++) await run(clock, again, b);
		expect((await a.decks.review('d'))?.after, 'A is asked about edit two').toContain('edit two');
	});

	it("a question trashed in Drive and put back is asked again, and no other device closes it", async () => {
		const t = await twoDevices();
		const { a, b, clock, drive } = t;
		await t.outsideEdit(a, '# B (typed in Drive)');
		for (let i = 0; i < 2; i++) await run(clock, a, b);
		// Trashed in Drive by hand, then put back, with A away: B drops its copy, then takes it again.
		drive.device('a').offline = true;
		const id = t.question()?.id as string;
		drive.web().trash(id);
		for (let i = 0; i < 2; i++) await run(clock, b);
		expect(await b.decks.review('d'), 'B dropped its copy').toBeNull();
		drive.web().untrash(id);
		for (let i = 0; i < 2; i++) await run(clock, b);
		expect(t.question(), "A's question stays in Drive").toBeDefined();
		drive.device('a').offline = false;
		for (let i = 0; i < 2; i++) await run(clock, a, b);
		expect(await a.decks.review('d'), 'A still asks').not.toBeNull();
		// The same with A here: Drive took the question away, nobody answered it, so A asks again when it is put back.
		drive.web().trash(id);
		for (let i = 0; i < 2; i++) await run(clock, a, b);
		expect(await a.decks.review('d'), 'A dropped its copy').toBeNull();
		drive.web().untrash(id);
		// The first try to write it here fails (a full disk): the next one still knows that nobody answered.
		const write = vi.spyOn(a.vault, 'write').mockRejectedValueOnce(new Error('disk full'));
		for (let i = 0; i < 3; i++) await run(clock, a, b);
		expect(write).toHaveBeenCalled();
		write.mockRestore();
		expect(await a.decks.review('d'), 'A asks again').not.toBeNull();
	});

	it('a question trashed in Drive is asked again when put back, even if the tab closed while its copy here was removed', async () => {
		const t = await twoDevices();
		const { a, clock, drive } = t;
		drive.device('b').offline = true;
		await t.outsideEdit(a, '# B (typed in Drive)');
		await run(clock, a);
		const id = t.question()?.id as string;
		drive.web().trash(id);
		const restore = t.closeAtRemoval();
		await run(clock, a);
		restore();
		expect(await a.decks.review('d'), 'A dropped its copy').toBeNull();
		const again = t.reopen();
		await run(clock, again);
		drive.web().untrash(id);
		for (let i = 0; i < 2; i++) await run(clock, again);
		expect(await a.decks.review('d'), 'A asks again').not.toBeNull();
	});

	it('a tab that closes while an answered question is removed still drops the files another device compacted away', async () => {
		const t = await twoDevices();
		const { a, b, clock, drive } = t;
		await t.outsideEdit(b, '# B (typed in Drive)');
		await editMany(clock, b, 'd', COMPACT_AT - 2, 'b', a);
		expect((await a.decks.review('d'))?.by, 'B asks').toBe(await b.vault.deviceId());
		// With A away, B compacts the deck and answers: A hears of both in one pull.
		drive.device('a').offline = true;
		await editMany(clock, b, 'd', 4, 'c');
		await run(clock, b);
		await b.decks.closeReview('d');
		for (let i = 0; i < 2; i++) await run(clock, b);
		const inDrive = docFiles(drive, 'd')
			.map((f) => f.path)
			.sort();
		expect(inDrive.length, 'B compacted').toBeLessThan(COMPACT_AT / 2);
		drive.device('a').offline = false;
		const restore = t.closeAtRemoval();
		await run(clock, a);
		restore();
		expect(await a.decks.review('d'), 'the tab closed at the removal').toBeNull();
		const again = t.reopen();
		for (let i = 0; i < 3; i++) await run(clock, again, b);
		expect(
			docFiles(drive, 'd')
				.map((f) => f.path)
				.sort(),
			'A sent no compacted file back',
		).toEqual(inDrive);
		expect(await a.decks.fullText('d')).toBe(await b.decks.fullText('d'));
	});

	it("a question another device adds to while this one's answer goes up is asked", async () => {
		const t = await twoDevices();
		const { a, b, clock, drive } = t;
		await t.outsideEdit(a, '# B (edit one)');
		for (let i = 0; i < 2; i++) await run(clock, a, b);
		drive.device('a').offline = true;
		const refused = drive.fault({ device: 'b', path: new RegExp(`/upload/.*${t.question()?.id}`), status: 400, times: 1000 });
		await t.bTakes('# B (edit two)');
		await a.decks.closeReview('d');
		drive.device('a').offline = false;
		await run(clock, a);
		refused.times = 0;
		for (let i = 0; i < 3; i++) await run(clock, b, a);
		expect((await a.decks.review('d'))?.after, 'A is asked about edit two').toContain('edit two');
	});
});

describe('sync engine: a Library file a photo record still names (the checker on #4162)', () => {
	for (const keeps of [true, false]) {
		it(`a photo deleted on another device ${keeps ? 'that this one still lists comes back to Drive as record and file together' : 'that no record here names stays in the trash'}`, async () => {
			const drive = fakeDrive();
			const clock = manualClock();
			const lib: LibraryHooks = { publish: async () => {}, arrived: async () => {}, keeps: async (p) => (keeps ? [p, '.feybon/media/p.json'] : []) };
			const a = await device(drive, clock, 'a', { library: lib });
			a.engine.start();
			await a.vault.write('.feybon/media/p.json', '{"v":1,"id":"p"}');
			await a.vault.write('Library/Images/p.png', new Uint8Array([1, 2, 3]));
			await run(clock, a);
			// Another device deleted the photo: its record and its file went to Drive's trash.
			for (const path of ['Feybon/.feybon/media/p.json', 'Feybon/Library/Images/p.png']) drive.web().trash(drive.files().find((x) => x.path === path && !x.trashed)?.id as string);
			await run(clock, a);
			await run(clock, a);
			const live = (path: string) => drive.files().filter((x) => x.path === path && !x.trashed).length;
			// Record and file come back as a pair, or neither does.
			expect(live('Feybon/Library/Images/p.png')).toBe(keeps ? 1 : 0);
			expect(live('Feybon/.feybon/media/p.json')).toBe(keeps ? 1 : 0);
		});
	}
});

