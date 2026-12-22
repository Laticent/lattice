// @vitest-environment node
/**
 * Mergeable files (storage slice 8): each deck's chat, `.lattice/chats/<id>.yjs`, and the settings that roam,
 * `.lattice/settings.json`, carried between devices over the fake Drive. Devices are memory vaults with the real hooks
 * (`chat-sync.ts`, `settings-sync.ts`); the chat store is an in-memory one that merges with the app's own function
 * (`chat-doc.ts` `mergeChatState`). Waits are on the engines' `busy()` signal and a controlled clock, Yjs client ids and
 * message ids are seeded, and the property test prints its seeds (HARD RULE #32).
 */

import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { applyDiff, chatDocOk, holdsMore, mergeChatState, messagesOf, viewOf, type Yjs } from '../../components/studio/chat-doc';
import { type ChatSyncStore, chatSyncHooks } from '../../components/studio/chat-sync';
import { DeckVault } from '../../components/studio/deck-vault';
import { mergeSettings, parseSettingsFile, ROAMING_SETTINGS, type SettingsIo, settingsBytes, settingsSyncHooks, stampSettings } from '../../components/studio/settings-sync';
import type { ChatMessage } from '../../components/studio/studio-store';
import { DRIVE_FILE_SCOPE } from '../drive-auth/protocol';
import { TokenCore } from '../drive-auth/token-core';
import { type FakeDrive, fakeDrive } from '../vault/fake-drive.test-helper';
import { openMemoryVault } from '../vault/memory';
import type { VaultHandle } from '../vault/types';
import { seeded } from './drive-api';
import { type Clock, MERGE_WALK, type MergeHooks, SyncEngine } from './engine';
import { memoryStore } from './store';

const Ym = Y as unknown as Yjs;
type Timer = { at: number; fn: () => void; seq: number };

function manualClock(start = Date.UTC(2026, 0, 1)) {
	let t = start;
	let seq = 0;
	const timers: Timer[] = [];
	const clock: Clock & { advance(ms: number): Promise<void> } = {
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
	};
	return clock;
}

const engines = new Set<SyncEngine>();
const deckEngines = new Set<DeckVault>();
async function settle() {
	const tick = () => new Promise<void>((r) => setImmediate(r));
	await tick();
	for (let i = 0; i < 100_000 && ([...engines].some((e) => e.busy()) || [...deckEngines].some((d) => d.busy())); i++) await tick();
	await tick();
}

// ── An in-memory chat store: one Y.Doc per deck, merged with the app's own function ──────────────────────────────────

type MemChats = ChatSyncStore & {
	view(deck: string): ChatMessage[];
	send(deck: string, msg: ChatMessage): void;
	remove(deck: string, id: string): void;
	dropped: Set<string>;
};

function memChats(client: number): MemChats {
	const docs = new Map<string, Y.Doc>();
	const dropped = new Set<string>();
	const watchers = new Set<(id: string | null) => void>();
	const fire = (id: string) => {
		for (const w of watchers) w(id);
	};
	const docOf = (deck: string) => {
		let d = docs.get(deck);
		if (!d) {
			d = new Y.Doc();
			d.clientID = client; // seeded (#32): the same seed builds the same documents
			docs.set(deck, d);
			dropped.delete(deck);
		}
		return d;
	};
	const view = (deck: string) => {
		const d = docs.get(deck);
		return d ? viewOf(messagesOf(d as never), new WeakMap()) : [];
	};
	return {
		dropped,
		view,
		send(deck, msg) {
			const d = docOf(deck);
			const base = view(deck);
			applyDiff(Ym, d as never, [...base, msg], { base });
			fire(deck);
		},
		remove(deck, id) {
			const d = docOf(deck);
			const base = view(deck);
			applyDiff(Ym, d as never, base.filter((m) => m.id !== id), { base });
			fire(deck);
		},
		ids: async () => [...docs.keys()],
		state: async (deck) => {
			const d = docs.get(deck);
			return d ? Y.encodeStateAsUpdateV2(d) : null;
		},
		async merge(deck, remote) {
			if (dropped.has(deck)) return null;
			const d = docs.get(deck);
			const merged = mergeChatState(Ym, d ? Y.encodeStateAsUpdateV2(d) : null, remote);
			if (!merged) return null;
			Y.applyUpdateV2(docOf(deck), remote);
			return { state: merged, ahead: holdsMore(Ym, merged, remote) };
		},
		async drop(deck) {
			docs.get(deck)?.destroy();
			docs.delete(deck);
			dropped.add(deck);
			fire(deck);
		},
		watch(fn) {
			watchers.add(fn);
			return () => watchers.delete(fn);
		},
	};
}

// ── Settings: an in-memory Studio ────────────────────────────────────────────────────────────────────────────────────

const DEFAULTS: Record<string, unknown> = { validation: true, pageNumbers: true, headerFooter: false, language: 'en-US', handleStyle: 'knob', posture: 'write', editMode: 'compose', crashReports: false, calloutGrid: false };
function memSettings(clock: { now(): number }, skew = 0): SettingsIo & { stored(): Record<string, unknown>; set(p: Record<string, unknown>): void; applied: number } {
	let raw: Record<string, unknown> = {};
	const io = {
		applied: 0,
		current: () => ({ ...DEFAULTS, ...raw }),
		stored: () => raw,
		apply(p: Record<string, unknown>) {
			raw = { ...raw, ...p };
			io.applied++;
		},
		set(p: Record<string, unknown>) {
			raw = { ...raw, ...p };
		},
		now: () => clock.now() + skew,
	};
	return io;
}

type Dev = { name: string; vault: VaultHandle; decks: DeckVault; engine: SyncEngine; chats: MemChats; settings: ReturnType<typeof memSettings>; dev: ReturnType<FakeDrive['device']>; before: { fn: ((path: string, init?: RequestInit) => Promise<void>) | null } };

async function device(drive: FakeDrive, clock: ReturnType<typeof manualClock>, name: string, opts: { client?: number; skew?: number; merges?: boolean } = {}): Promise<Dev> {
	let n = 0;
	const vault = await openMemoryVault({ randomId: () => `${name}-${String(++n).padStart(6, '0')}` });
	const decks = new DeckVault({ vault, slot: 0, now: clock.now, timers: clock, hidden: () => false });
	deckEngines.add(decks);
	const dev = drive.device(name);
	const core = new TokenCore((u, i) => dev.fetch(u, i), clock.now);
	core.adopt(drive.token('me', 400 * 24 * 3600_000), 30 * 24 * 3600, DRIVE_FILE_SCOPE, null);
	await core.profile({ photo: false });
	const chats = memChats(opts.client ?? name.charCodeAt(0));
	const settings = memSettings(clock, opts.skew ?? 0);
	const before: Dev['before'] = { fn: null };
	const merges: MergeHooks[] = opts.merges === false ? [] : [chatSyncHooks(vault, chats), settingsSyncHooks(vault, settings)];
	const engine = new SyncEngine({
		vault,
		call: async (p, i) => {
			const f = before.fn;
			if (f) await f(p, i);
			return core.drive(p, i);
		},
		token: async () => core.status(),
		store: memoryStore(),
		decks: decks.syncHooks(),
		merges,
		clock,
		seed: 1,
		visible: () => true,
	});
	engines.add(engine);
	engine.start();
	return { name, vault, decks, engine, chats, settings, dev, before };
}

async function run(clock: ReturnType<typeof manualClock>, ...devs: Dev[]) {
	let done = false;
	const all = Promise.all(devs.map((d) => d.engine.syncNow().then(() => d.engine.idle()))).finally(() => {
		done = true;
	});
	for (let i = 0; i < 600 && !done; i++) await clock.advance(i === 0 ? 0 : 1_000);
	await all;
	const working = () => devs.some((d) => (d.engine as unknown as { running: unknown }).running !== null);
	for (let i = 0; i < 600 && working(); i++) await clock.advance(i === 0 ? 0 : 1_000);
}
/** Cycles until every device has run `rounds` times in turn: what a few polls do. */
async function rounds(clock: ReturnType<typeof manualClock>, n: number, ...devs: Dev[]) {
	for (let i = 0; i < n; i++) for (const d of devs) await run(clock, d);
}

const msg = (id: string, role: 'user' | 'assistant', content: string): ChatMessage => ({ id, role, content });
const ids = (d: Dev, deck = 'q3') => d.chats.view(deck).map((m) => m.id);
const chatFile = (drive: FakeDrive, deck = 'q3') => drive.files().find((f) => f.path === `Lattice/.lattice/chats/${deck}.yjs` && !f.trashed);
function driveView(drive: FakeDrive, deck = 'q3'): string[] {
	const f = chatFile(drive, deck);
	const d = new Y.Doc();
	if (f?.bytes) Y.applyUpdateV2(d, f.bytes);
	return viewOf(messagesOf(d as never), new WeakMap()).map((m) => m.id as string);
}

describe('chat sync: a deck chat on two devices (storage slice 8)', () => {
	it('carries turns both ways, online and offline, and keeps every turn once', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.chats.send('q3', msg('a1', 'user', 'Summarize Q3'));
		await rounds(clock, 2, a, b);
		expect(ids(b)).toEqual(['a1']);
		b.chats.send('q3', msg('b1', 'assistant', 'Revenue is up'));
		await rounds(clock, 2, b, a);
		expect(ids(a)).toEqual(['a1', 'b1']);
		// Both offline, both add, then back: neither turn lost, none twice.
		a.dev.offline = b.dev.offline = true;
		a.chats.send('q3', msg('a2', 'user', 'And costs?'));
		b.chats.send('q3', msg('b2', 'user', 'Add a chart'));
		await rounds(clock, 1, a, b);
		a.dev.offline = b.dev.offline = false;
		await rounds(clock, 3, a, b);
		expect(new Set(ids(a))).toEqual(new Set(['a1', 'b1', 'a2', 'b2']));
		expect(ids(a)).toEqual(ids(b));
		expect(ids(a).length).toBe(4);
		expect(driveView(drive)).toEqual(ids(a));
		expect(a.engine.status().phase).toBe('synced');
		expect(b.engine.status().phase).toBe('synced');
	});

	it('loses nothing when one device overwrites the other’s upload between its head check and its upload', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.chats.send('q3', msg('a1', 'user', 'first'));
		await rounds(clock, 2, a, b);
		const fileId = chatFile(drive)?.id as string;
		expect(fileId).toBeTruthy();
		a.chats.send('q3', msg('a2', 'user', 'from a'));
		b.chats.send('q3', msg('b2', 'user', 'from b'));
		// a pushes first and passes its head check; just before its upload lands, b pushes its own copy (which has not
		// seen a's). a's upload then overwrites b's in Drive: Drive has no compare-and-swap.
		let raced = false;
		a.before.fn = async (p, init) => {
			if (raced || init?.method !== 'PATCH' || !p.includes(`/upload/drive/v3/files/${fileId}`)) return;
			raced = true;
			await run(clock, b);
		};
		await run(clock, a);
		a.before.fn = null;
		expect(raced).toBe(true);
		expect(driveView(drive)).not.toContain('b2'); // b's upload was overwritten
		// b still holds its turn: its next cycle sees a copy it did not write, merges it, and sends what it lacks.
		await rounds(clock, 2, b, a);
		expect(new Set(ids(a))).toEqual(new Set(['a1', 'a2', 'b2']));
		expect(ids(a)).toEqual(ids(b));
		expect(new Set(driveView(drive))).toEqual(new Set(['a1', 'a2', 'b2']));
	});

	it('an overwritten upload comes back from Drive’s revisions even when the device that made it never returns', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		const c = await device(drive, clock, 'c');
		a.chats.send('q3', msg('a1', 'user', 'first'));
		await rounds(clock, 2, a, b, c);
		const fileId = chatFile(drive)?.id as string;
		a.chats.send('q3', msg('a2', 'user', 'from a'));
		b.chats.send('q3', msg('b2', 'user', 'from b, then gone'));
		let raced = false;
		a.before.fn = async (p, init) => {
			if (raced || init?.method !== 'PATCH' || !p.includes(`/upload/drive/v3/files/${fileId}`)) return;
			raced = true;
			await run(clock, b);
		};
		await run(clock, a);
		a.before.fn = null;
		expect(raced).toBe(true);
		expect(driveView(drive)).not.toContain('b2');
		b.dev.offline = true; // wiped: b never syncs again
		// c pulls a head it did not write, walks back to the revision it last merged, and finds b's turn on the way.
		await rounds(clock, 2, c, a);
		expect(new Set(ids(c))).toEqual(new Set(['a1', 'a2', 'b2']));
		expect(new Set(ids(a))).toEqual(new Set(['a1', 'a2', 'b2']));
		expect(new Set(driveView(drive))).toEqual(new Set(['a1', 'a2', 'b2']));
	});

	it('a chat store that fails to write merges the same copy on the next cycle, and never overwrites Drive in its place', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.chats.send('q3', msg('a1', 'user', 'hello'));
		await rounds(clock, 2, a, b);
		a.chats.send('q3', msg('a2', 'assistant', 'from a'));
		b.chats.send('q3', msg('b1', 'user', 'from b'));
		await rounds(clock, 1, a);
		const merge = b.chats.merge;
		let failed = 0;
		b.chats.merge = async (...args) => {
			if (failed++ === 0) throw new DOMException('full', 'QuotaExceededError');
			return merge(...args);
		};
		await run(clock, b);
		expect(failed).toBe(1);
		expect(new Set(driveView(drive))).toEqual(new Set(['a1', 'a2'])); // b did not overwrite a's copy
		await rounds(clock, 2, b, a);
		expect(new Set(ids(b))).toEqual(new Set(['a1', 'a2', 'b1']));
		expect(ids(a)).toEqual(ids(b));
	});

	it('two devices that hold the same chat, merged in either order, write the same bytes (no endless re-send)', () => {
		const one = new Y.Doc();
		one.clientID = 1;
		const two = new Y.Doc();
		two.clientID = 2;
		const view = (d: Y.Doc) => viewOf(messagesOf(d as never), new WeakMap());
		applyDiff(Ym, one as never, [msg('x', 'user', 'one')], { base: [] });
		applyDiff(Ym, two as never, [msg('y', 'user', 'two')], { base: [] });
		applyDiff(Ym, two as never, view(two).slice(1), { base: view(two) });
		const u1 = Y.encodeStateAsUpdateV2(one);
		const u2 = Y.encodeStateAsUpdateV2(two);
		const ab = mergeChatState(Ym, u1, u2) as Uint8Array;
		const ba = mergeChatState(Ym, u2, u1) as Uint8Array;
		expect(ab).toEqual(ba);
		expect(holdsMore(Ym, ab, ba)).toBe(false);
		expect(holdsMore(Ym, ab, u1)).toBe(true);
	});

	it('keeps a removal: a turn deleted on one device stays deleted on the other, even from a stale copy', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.chats.send('q3', msg('a1', 'user', 'keep'));
		a.chats.send('q3', msg('a2', 'assistant', 'regenerate me'));
		await rounds(clock, 2, a, b);
		b.dev.offline = true;
		a.chats.remove('q3', 'a2');
		a.chats.send('q3', msg('a3', 'assistant', 'the new reply'));
		await rounds(clock, 1, a);
		b.chats.send('q3', msg('b1', 'user', 'meanwhile'));
		b.dev.offline = false;
		await rounds(clock, 3, b, a);
		expect(ids(a)).not.toContain('a2');
		expect(ids(a)).toEqual(ids(b));
		expect(new Set(ids(a))).toEqual(new Set(['a1', 'a3', 'b1']));
	});

	it('converges with every turn kept once and no removal undone, for random edits on three devices (seeds 3, 19, 47)', async () => {
		for (const seed of [3, 19, 47]) {
			console.log(`chat sync property seed ${seed}`);
			const rand = seeded(seed);
			const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
			const drive = fakeDrive();
			const clock = manualClock();
			const devs = [await device(drive, clock, 'a', { client: seed * 10 + 1 }), await device(drive, clock, 'b', { client: seed * 10 + 2 }), await device(drive, clock, 'c', { client: seed * 10 + 3 })];
			const sent = new Set<string>();
			const removed = new Set<string>();
			let k = 0;
			for (let step = 0; step < 40; step++) {
				const d = pick(devs);
				const r = rand();
				if (r < 0.15) d.dev.offline = !d.dev.offline;
				else if (r < 0.3) {
					const mine = d.chats.view('q3').filter((m) => !removed.has(m.id as string));
					if (mine.length) {
						const victim = pick(mine).id as string;
						d.chats.remove('q3', victim);
						removed.add(victim);
					}
				} else if (r < 0.7) {
					const id = `${d.name}${++k}`;
					d.chats.send('q3', msg(id, rand() < 0.5 ? 'user' : 'assistant', `turn ${k}`));
					sent.add(id);
				} else await run(clock, d);
			}
			for (const d of devs) d.dev.offline = false;
			await rounds(clock, 4, ...devs);
			const want = [...sent].filter((id) => !removed.has(id)).sort();
			for (const d of devs) {
				expect([...ids(d)].sort(), `seed ${seed} device ${d.name}`).toEqual(want);
				expect(ids(d), `seed ${seed}: same order everywhere`).toEqual(ids(devs[0]));
			}
			expect([...driveView(drive)].sort(), `seed ${seed}: Drive`).toEqual(want);
		}
	}, 120_000);

	it('refuses a chat file from Drive that is not a chat, and sends its own state in its place', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.chats.send('q3', msg('a1', 'user', 'mine'));
		await rounds(clock, 2, a, b);
		const id = chatFile(drive)?.id as string;
		// 1. Bytes that are not a Yjs update.
		drive.web().update(id, new Uint8Array([1, 2, 3, 250, 251]));
		await rounds(clock, 2, b, a);
		expect(ids(a)).toEqual(['a1']);
		expect(ids(b)).toEqual(['a1']);
		expect(driveView(drive)).toEqual(['a1']); // the good copy went back up
		// 2. A valid update whose messages hold a string, not a message.
		const bad = new Y.Doc();
		bad.getArray('messages').push(['not a message']);
		drive.web().update(id, Y.encodeStateAsUpdateV2(bad));
		await rounds(clock, 2, b, a);
		expect(ids(b)).toEqual(['a1']);
		expect(b.engine.status().phase).toBe('synced');
		// 3. A valid chat that also carries another root type: merged, and nothing but its messages shows.
		const extra = new Y.Doc();
		Y.applyUpdateV2(extra, chatFile(drive)?.bytes as Uint8Array);
		extra.getText('elsewhere').insert(0, '<script>x</script>');
		drive.web().update(id, Y.encodeStateAsUpdateV2(extra));
		await rounds(clock, 2, b, a);
		expect(ids(b)).toEqual(['a1']);
		expect(chatDocOk(Ym, extra as never)).toBe(true);
	});

	it('a deck deleted on one device drops its chat on the other, and Drive keeps no live chat file', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		const c = await device(drive, clock, 'c');
		await a.decks.save('q3', '', '# Q3\n');
		await a.decks.promoteAll();
		a.chats.send('q3', msg('a1', 'user', 'about this deck'));
		await rounds(clock, 2, a, b, c);
		expect(ids(b)).toEqual(['a1']);
		c.dev.offline = true; // asleep through the delete, its chat unchanged
		// The Studio deletes a deck and its chat together (studio-store deleteDeck).
		await a.decks.remove('q3');
		await a.chats.drop('q3');
		await rounds(clock, 2, a, b);
		expect(await b.decks.readDeck('q3')).toBeNull();
		expect(b.chats.dropped.has('q3')).toBe(true);
		expect(chatFile(drive)).toBeUndefined();
		c.dev.offline = false;
		await rounds(clock, 2, c, a, b);
		expect(chatFile(drive)).toBeUndefined(); // c did not send it back
		expect(c.chats.dropped.has('q3')).toBe(true);
	});

	it('costs no Drive call while no chat or setting changes, and one head read plus one update per chat change', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.chats.send('q3', msg('a1', 'user', 'hello'));
		a.settings.set({ calloutGrid: true });
		await rounds(clock, 2, a);
		const quiet = drive.calls.length;
		await rounds(clock, 3, a);
		const after = drive.calls.slice(quiet);
		expect(after.filter((c) => c.kind !== 'changes').map((c) => c.kind)).toEqual([]);
		const before = drive.calls.length;
		a.chats.send('q3', msg('a2', 'assistant', 'hi'));
		await run(clock, a);
		const kinds = drive.calls.slice(before).map((c) => c.kind).filter((k) => k !== 'changes');
		// One head read (metadata, 5 units) and one update (write, 50 units): the chat costs no download or list.
		expect(kinds.sort()).toEqual(['metadata', 'write']);
	});

	it('a pulled chat costs one revision list and one download per upload since this device last merged, capped', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.chats.send('q3', msg('a1', 'user', 'hello'));
		await rounds(clock, 2, a, b);
		const pull = async () => {
			const before = drive.calls.length;
			await run(clock, b);
			return drive.calls.slice(before).map((c) => c.kind).filter((k) => k !== 'changes').sort();
		};
		// Online: one change between polls costs the list (1 unit) and the head (1 unit), found by revision id.
		a.chats.send('q3', msg('a2', 'assistant', 'turn 2'));
		await run(clock, a);
		expect(await pull()).toEqual(['download', 'list']);
		// Away for four uploads: each one between the copy b knows and the head is downloaded once.
		for (let n = 3; n < 7; n++) {
			a.chats.send('q3', msg(`a${n}`, 'assistant', `turn ${n}`));
			await run(clock, a);
		}
		expect(await pull()).toEqual(['download', 'download', 'download', 'download', 'list']);
		// Away for more than MERGE_WALK uploads: the walk stops at MERGE_WALK downloads.
		for (let n = 7; n < 20; n++) {
			a.chats.send('q3', msg(`a${n}`, 'assistant', `turn ${n}`));
			await run(clock, a);
		}
		expect((await pull()).filter((k) => k === 'download')).toHaveLength(MERGE_WALK);
		expect(ids(b)).toEqual(ids(a));
	});
});

describe('settings sync: last writer wins per key (storage slice 8)', () => {
	it('two devices that change different settings both keep both; the same setting goes to the later change', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		a.settings.set({ calloutGrid: true });
		clock.advance(10);
		b.settings.set({ pageNumbers: false });
		await rounds(clock, 3, a, b);
		for (const d of [a, b]) expect(d.settings.current()).toMatchObject({ calloutGrid: true, pageNumbers: false });
		a.settings.set({ language: 'it-IT' });
		await clock.advance(5_000);
		b.settings.set({ language: 'fr-FR' });
		await rounds(clock, 3, a, b);
		for (const d of [a, b]) expect(d.settings.current().language).toBe('fr-FR');
		// Per device: never in the file, never applied elsewhere.
		a.settings.set({ posture: 'craft', editMode: 'code', crashReports: true });
		await rounds(clock, 3, a, b);
		expect(b.settings.current()).toMatchObject({ posture: 'write', editMode: 'compose', crashReports: false });
		const file = drive.files().find((f) => f.path === 'Lattice/.lattice/settings.json');
		const keys = Object.keys(JSON.parse(new TextDecoder().decode(file?.bytes as Uint8Array)).keys);
		expect(keys.every((k) => (ROAMING_SETTINGS as readonly string[]).includes(k))).toBe(true);
	});

	it('a device whose clock runs hours ahead does not win a change made after its own was seen; a reset roams', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const fast = await device(drive, clock, 'f', { skew: 3 * 3600_000 });
		const slow = await device(drive, clock, 's');
		fast.settings.set({ handleStyle: 'reticle' });
		await rounds(clock, 2, fast, slow);
		expect(slow.settings.current().handleStyle).toBe('reticle');
		slow.settings.set({ handleStyle: 'knob' }); // a reset, after seeing fast's change, by its own (slower) clock
		await rounds(clock, 3, slow, fast);
		expect(fast.settings.current().handleStyle).toBe('knob');
		// And back: the fast device's next change wins again.
		fast.settings.set({ handleStyle: 'reticle' });
		await rounds(clock, 3, fast, slow);
		expect(slow.settings.current().handleStyle).toBe('reticle');
	});

	it('a new device’s untouched defaults never overwrite settings another device chose', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		a.settings.set({ validation: false });
		await rounds(clock, 2, a);
		await clock.advance(60_000);
		const fresh = await device(drive, clock, 'n');
		await rounds(clock, 3, fresh, a);
		expect(fresh.settings.current().validation).toBe(false);
		expect(a.settings.current().validation).toBe(false);
	});

	it('applies only values valid in this build, and never overwrites a choice a newer build made', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const old = await device(drive, clock, 'o');
		a.settings.set({ handleStyle: 'reticle' });
		await rounds(clock, 2, a, old);
		expect(old.settings.current().handleStyle).toBe('reticle');
		// A newer build writes a choice this build does not know, and a wrong-typed switch, straight into Drive's copy.
		const f = drive.files().find((x) => x.path === 'Lattice/.lattice/settings.json');
		const file = JSON.parse(new TextDecoder().decode(f?.bytes as Uint8Array));
		file.keys.handleStyle = { value: 'hologram', at: clock.now() + 1_000, by: 'zz-newer' };
		file.keys.validation = { value: 'false', at: clock.now() + 1_000, by: 'zz-newer' };
		drive.web().update(f?.id as string, JSON.stringify(file));
		await rounds(clock, 3, old, a);
		expect(old.settings.current().handleStyle).toBe('reticle'); // not applied here
		expect(old.settings.current().validation).toBe(true); // a string never reaches a switch
		const after = JSON.parse(new TextDecoder().decode(drive.files().find((x) => x.path === 'Lattice/.lattice/settings.json')?.bytes as Uint8Array));
		expect(after.keys.handleStyle.value).toBe('hologram'); // and never stamped over
	});

	it('a setting changed here while Drive’s copy was on its way keeps its value, and wins', async () => {
		const drive = fakeDrive();
		const clock = manualClock();
		const a = await device(drive, clock, 'a');
		const b = await device(drive, clock, 'b');
		await rounds(clock, 1, a, b);
		a.settings.set({ language: 'it-IT' });
		await rounds(clock, 1, a);
		// b changes the same setting after its last publish, before its pull brings a's copy.
		const before = b.before;
		let once = false;
		before.fn = async (p) => {
			if (once || !p.includes('/changes')) return;
			once = true;
			b.settings.set({ language: 'fr-FR' });
		};
		await run(clock, b);
		before.fn = null;
		expect(once).toBe(true);
		expect(b.settings.current().language).toBe('fr-FR');
		await rounds(clock, 3, b, a);
		expect(a.settings.current().language).toBe('fr-FR');
		expect(b.settings.current().language).toBe('fr-FR');
	});

	it('reads only allowlisted settings of the right type from a file in Drive', () => {
		const f = parseSettingsFile(
			JSON.stringify({
				v: 1,
				keys: {
					calloutGrid: { value: true, at: 5, by: 'x' },
					openRouterKey: { value: 'sk-or-secret', at: 9, by: 'x' },
					posture: { value: 'craft', at: 9, by: 'x' },
					language: { value: 'x'.repeat(500), at: 9, by: 'x' },
					pageNumbers: { value: { evil: 1 }, at: 9, by: 'x' },
					validation: { value: false, at: Number.POSITIVE_INFINITY, by: 'x' },
				},
			}),
		);
		expect(f?.keys).toEqual({ calloutGrid: { value: true, at: 5, by: 'x' } });
		expect(parseSettingsFile('{"v":2,"keys":{}}')).toBeNull();
		expect(parseSettingsFile('not json')).toBeNull();
		// An unknown key on this device is never stamped.
		expect(stampSettings(null, { secretKey: 'x', calloutGrid: true }, { secretKey: 'x', calloutGrid: true }, 1, 'd')?.keys).toEqual({ calloutGrid: { value: true, at: 1, by: 'd' } });
		// Ties go to the larger device id, the same on both sides.
		const l = { v: 1 as const, keys: { language: { value: 'a', at: 7, by: 'b' } } };
		const r = { v: 1 as const, keys: { language: { value: 'z', at: 7, by: 'a' } } };
		expect(mergeSettings(l, r).merged.keys.language?.value).toBe('a');
		expect(mergeSettings(r, l).merged.keys.language?.value).toBe('a');
		expect(new TextDecoder().decode(settingsBytes(mergeSettings(l, r).merged))).toBe(new TextDecoder().decode(settingsBytes(mergeSettings(r, l).merged)));
	});
});
