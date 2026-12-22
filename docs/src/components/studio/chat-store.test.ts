// chat-store: one Yjs document per deck in IndexedDB (engineering/decisions/2026-11-12-chat-threads-crdt.md §11).
// A "reload" is `__resetChatStoreForTests()` with the same fake IndexedDB and localStorage kept. A SECOND TAB is a second
// copy of the module (`vi.resetModules()` + `import()`): its own documents, the same database and localStorage, and a
// real BroadcastChannel between the two. Every wait is on a signal: a save's promise, a subscription firing (#32).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { applyDiff, messagesOf, newMessageId, viewOf, type Yjs } from './chat-doc';
import * as ownEngine from './chat-engine';
import type { ChatStoreError } from './chat-store';
import * as store from './chat-store';
import type { ChatMessage } from './studio-store';

type Store = typeof store;
const { CHAT_PREFIX, CHAT_DOC_PREFIX } = store;
const msg = (content: string, role: ChatMessage['role'] = 'user'): ChatMessage => ({ id: newMessageId(), role, content });
const texts = (list: readonly ChatMessage[]) => list.map((m) => m.content);
const Ym = Y as unknown as Yjs;
/** This tab's engine: imported statically, so it is the copy chat-store.ts loads (a later `vi.resetModules()` makes new ones). */
const engine = async () => ownEngine;
const reload = () => store.__resetChatStoreForTests({ backend: 'idb' });
const legacy = (deckId: string, list: { role: string; content: string }[]) => localStorage.setItem(CHAT_PREFIX + deckId, JSON.stringify(list));

/** Another device's chat for the deck, built from `base` (a state it already holds) plus `add`. */
function remoteDoc(add: ChatMessage[], base?: Uint8Array): Uint8Array {
	const d = new Y.Doc();
	if (base) Y.applyUpdateV2(d, base);
	const view = viewOf(messagesOf(d as never), new WeakMap());
	applyDiff(Ym, d as never, [...view, ...add], { base: view });
	return Y.encodeStateAsUpdateV2(d);
}
/** What a fresh page reads for the deck. */
async function stored(deckId: string): Promise<string[]> {
	await store.chatsSettled();
	reload();
	await store.hydrateChat(deckId);
	return texts(store.readChat(deckId));
}
/** Send a message from `s`'s current view, as the panel does. */
async function send(s: Store, deckId: string, content: string, role: ChatMessage['role'] = 'user'): Promise<ChatMessage> {
	const base = s.readChat(deckId);
	const m = msg(content, role);
	expect(await s.writeChat(deckId, [...base, m], base)).toBe(true);
	return m;
}
/** Resolves the next time `s` reports a change to the deck that satisfies `ok`. */
function changed(s: Store, deckId: string, ok: (view: ChatMessage[]) => boolean): Promise<void> {
	return new Promise((resolve) => {
		if (ok(s.readChat(deckId))) return resolve();
		const off = s.subscribeChat(deckId, () => {
			if (!ok(s.readChat(deckId))) return;
			off();
			resolve();
		});
	});
}
/** A second tab: a fresh copy of the store module on the same database. */
async function otherTab(): Promise<Store> {
	vi.resetModules();
	const b = (await import('./chat-store')) as Store;
	expect(b, 'the second tab must be its own copy of the module').not.toBe(store);
	b.__resetChatStoreForTests({ backend: 'idb' });
	return b;
}
const tabs: Store[] = [];
async function tabB(): Promise<Store> {
	const b = await otherTab();
	tabs.push(b);
	return b;
}
/** Seed the previous build's database with a v1 record, as #3138's build stored it. */
function seedOldDb(deckId: string, messages: { role: string; content: string }[]): Promise<void> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open('lattice-studio-chats', 1);
		req.onupgradeneeded = () => req.result.createObjectStore('chats', { keyPath: 'deckId' });
		req.onsuccess = () => {
			const t = req.result.transaction('chats', 'readwrite');
			t.objectStore('chats').put({ deckId, messages });
			t.oncomplete = () => {
				req.result.close();
				resolve();
			};
			t.onerror = () => reject(t.error);
		};
		req.onerror = () => reject(req.error);
	});
}
const failPuts = () => {
	const put = IDBObjectStore.prototype.put;
	IDBObjectStore.prototype.put = () => {
		throw new DOMException('full', 'QuotaExceededError');
	};
	return () => {
		IDBObjectStore.prototype.put = put;
	};
};

let errors: ChatStoreError[] = [];
beforeEach(() => {
	globalThis.indexedDB = new IDBFactory();
	localStorage.clear();
	reload();
	errors = [];
	store.onChatStoreError((e) => errors.push(e));
});
afterEach(async () => {
	await store.chatsSettled();
	for (const t of tabs.splice(0)) {
		await t.chatsSettled();
		t.__resetChatStoreForTests();
	}
	store.__resetChatStoreForTests();
});

describe('chat-store: storage', () => {
	it('stores a thread in IndexedDB, not localStorage, and reads it back after a reload', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'hello');
		await send(store, 'd', 'hi there', 'assistant');
		expect(Object.keys(localStorage).filter((k) => k.startsWith('lattice-studio-chat'))).toEqual([]);
		expect(await stored('d')).toEqual(['hello', 'hi there']);
	});

	it('loads `yjs` only when a chat is read: nothing before, so the boot path never pays for it', async () => {
		// The stand-in is read synchronously with no document.
		legacy('d', [{ role: 'user', content: 'before the load' }]);
		expect(store.chatLoaded('d')).toBe(false);
		expect(texts(store.readChat('d'))).toEqual(['before the load']);
		await store.hydrateChat('d');
		expect(store.chatLoaded('d')).toBe(true);
	});

	it('shows the legacy thread while the first read is in flight, then migrates it and frees the key', async () => {
		legacy('d', [{ role: 'user', content: 'asked before the upgrade' }]);
		expect(texts(store.readChat('d'))).toEqual(['asked before the upgrade']);
		await store.hydrateChat('d');
		expect(localStorage.getItem(CHAT_PREFIX + 'd')).toBeNull();
		expect(await stored('d')).toEqual(['asked before the upgrade']);
	});

	it('a save starts its transaction at once: a page that goes away right after two quick saves keeps both', async () => {
		await store.hydrateChat('d');
		const v0 = store.readChat('d');
		const q = msg('question');
		void store.writeChat('d', [...v0, q], v0);
		void store.addReply('d', q.id, msg('reply', 'assistant'));
		// The page goes away now: nothing queued in JavaScript runs any more, only transactions already made.
		store.__resetChatStoreForTests({ backend: 'idb' });
		await store.hydrateChat('d');
		expect(texts(store.readChat('d'))).toEqual(['question', 'reply']);
	});

	it('a save still in flight when the page goes away is kept in the fallback key, and the next load takes it in', async () => {
		await store.hydrateChat('d');
		const v0 = store.readChat('d');
		const saving = store.writeChat('d', [...v0, msg('sent just before a reload')], v0);
		dispatchEvent(new Event('pagehide')); // the save's transaction has not committed yet
		expect(localStorage.getItem(CHAT_DOC_PREFIX + 'd'), 'nothing outlived the page').not.toBeNull();
		await saving;
		expect(await stored('d')).toEqual(['sent just before a reload']);
		expect(localStorage.getItem(CHAT_DOC_PREFIX + 'd')).toBeNull(); // taken in, then removed
	});

	it('a repeated save changes nothing, and the cap keeps the newest 60', async () => {
		await store.hydrateChat('d');
		const base = store.readChat('d');
		const next = [...base, ...Array.from({ length: 70 }, (_, i) => msg(`m${i}`))];
		await store.writeChat('d', next, base);
		await store.writeChat('d', next, base);
		expect(texts(store.readChat('d'))).toEqual(next.slice(-60).map((m) => m.content));
		expect(await stored('d')).toEqual(next.slice(-60).map((m) => m.content));
	});

	it('the id stays out of the words: a view carries it as a field only', async () => {
		await store.hydrateChat('d');
		const m = await send(store, 'd', 'plain words');
		expect(store.readChat('d')[0]).toMatchObject({ id: m.id, role: 'user', content: 'plain words' });
	});
});

describe('chat-store: two tabs', () => {
	it('both tabs add turns and neither is lost, whatever each tab showed (main lost the first tab’s turn here)', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		await b.hydrateChat('d');
		// Both send from the same empty view, before either hears the other: the case last-writer-wins lost.
		const fromA = store.readChat('d');
		const fromB = b.readChat('d');
		await Promise.all([store.writeChat('d', [...fromA, msg('from tab a')], fromA), b.writeChat('d', [...fromB, msg('from tab b')], fromB)]);
		expect((await stored('d')).sort()).toEqual(['from tab a', 'from tab b']);
	});

	it('an open panel shows the other tab’s turn without a reload', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		await b.hydrateChat('d');
		const heard = changed(b, 'd', (v) => texts(v).includes('a turn in tab a'));
		await send(store, 'd', 'a turn in tab a');
		await heard;
		expect(texts(b.readChat('d'))).toEqual(['a turn in tab a']);
	});

	it('a turn heard while the other tab is still loading is not lost (#4088’s race)', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		const loadingB = b.hydrateChat('d');
		await send(store, 'd', 'while b loads');
		await loadingB;
		await changed(b, 'd', (v) => texts(v).includes('while b loads'));
	});

	it('a regenerate in one tab is not undone by a tab that still shows the old reply', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		const q = await send(store, 'd', 'question');
		const r1: ChatMessage = msg('first reply', 'assistant');
		await store.addReply('d', q.id, r1);
		await b.hydrateChat('d');
		await changed(b, 'd', (v) => texts(v).includes('first reply'));
		const staleB = b.readChat('d'); // B's panel still shows the first reply
		// A regenerates: the new reply replaces the first, by id.
		await store.addReply('d', q.id, msg('second reply', 'assistant'), [r1.id as string]);
		// B sends from its stale view, before it heard the regenerate.
		await b.writeChat('d', [...staleB, msg('b follows up')], staleB);
		await b.chatsSettled();
		expect(await stored('d')).toEqual(['question', 'second reply', 'b follows up']);
	});

	it('a reply stays under its question even when another tab’s turn went in at the same place', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		await b.hydrateChat('d');
		const q = await send(store, 'd', 'q from a');
		await changed(b, 'd', (v) => v.length === 1);
		// Concurrently: A's reply after its question, B's new question at the end, neither seeing the other.
		const baseB = b.readChat('d');
		await Promise.all([store.addReply('d', q.id, msg('reply to a', 'assistant')), b.writeChat('d', [...baseB, msg('q from b')], baseB)]);
		await changed(store, 'd', (v) => v.length === 3);
		await changed(b, 'd', (v) => v.length === 3);
		expect(texts(store.readChat('d'))).toEqual(['q from a', 'reply to a', 'q from b']);
		expect(texts(b.readChat('d'))).toEqual(texts(store.readChat('d')));
	});

	it('changes to different keys of one message in two tabs both stand', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		const r = await send(store, 'd', 'a card', 'assistant');
		await b.hydrateChat('d');
		const va = store.readChat('d');
		const vb = b.readChat('d');
		await Promise.all([
			store.writeChat('d', va.map((m) => (m.id === r.id ? { ...m, applied: true } : m)), va),
			b.writeChat('d', vb.map((m) => (m.id === r.id ? { ...m, cardAt: 7 } : m)), vb),
		]);
		reload();
		await store.chatsSettled();
		await b.chatsSettled();
		await store.hydrateChat('d');
		expect(store.readChat('d')[0]).toMatchObject({ applied: true, cardAt: 7 });
	});

	it('a remote change is shown but not stored or broadcast again by the tab that hears it', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		await b.hydrateChat('d');
		const puts = vi.spyOn(IDBObjectStore.prototype, 'put');
		const heard = changed(b, 'd', (v) => v.length === 1);
		await send(store, 'd', 'once');
		const afterSend = puts.mock.calls.length;
		await heard;
		await b.chatsSettled();
		expect(puts.mock.calls.length, 'the hearing tab stored the change again').toBe(afterSend);
		puts.mockRestore();
	});
});

describe('chat-store: removals hold', () => {
	it('a restore never brings back a message deleted since the backup (regenerate, compaction, cap)', async () => {
		await store.hydrateChat('d');
		const q = await send(store, 'd', 'question');
		const r1 = msg('old reply', 'assistant');
		await store.addReply('d', q.id, r1);
		const backup = store.readChat('d').map((m) => ({ ...m }));
		await store.addReply('d', q.id, msg('new reply', 'assistant'), [r1.id as string]);
		await store.writeChat('d', backup); // add-only
		expect(await stored('d')).toEqual(['question', 'new reply']);
	});

	it('a backup from before ids restores once, however often it is restored', async () => {
		await store.hydrateChat('d');
		const old = [
			{ role: 'user' as const, content: 'yes' },
			{ role: 'assistant' as const, content: 'ok' },
			{ role: 'user' as const, content: 'yes' },
		];
		await store.writeChat('d', old.map((m) => ({ ...m })));
		await store.writeChat('d', old.map((m) => ({ ...m })));
		expect(await stored('d')).toEqual(['yes', 'ok', 'yes']);
	});

	it('Undo compaction puts the summarized messages back before the first kept one', async () => {
		await store.hydrateChat('d');
		for (const w of ['m1', 'm2', 'm3', 'm4']) await send(store, 'd', w);
		const before = store.readChat('d');
		const compacted = [{ ...before[2], compacted: { summary: 'brief', count: 2, saved: 9 } }, before[3]];
		await store.writeChat('d', compacted, before);
		expect(texts(store.readChat('d'))).toEqual(['m3', 'm4']);
		const after = store.readChat('d');
		await store.writeChat('d', before, after);
		expect(store.readChat('d').map((m) => [m.content, !!m.compacted])).toEqual([
			['m1', false],
			['m2', false],
			['m3', false],
			['m4', false],
		]);
	});

	it('a deck dropped in one tab is not written back by a tab that missed the broadcast', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		await send(store, 'd', 'private');
		await b.hydrateChat('d');
		const vb = b.readChat('d');
		b.__resetChatStoreForTests({ backend: 'idb' }); // B's channel closes: it is frozen and hears nothing ...
		await b.hydrateChat('d');
		const frozen = b.readChat('d');
		await store.dropChat('d');
		// ... then wakes and saves from the view it held.
		expect(await b.writeChat('d', [...frozen, msg('after the drop')], frozen)).toBe(false);
		expect(vb.length).toBe(1);
		expect(await stored('d')).toEqual([]);
	});

	it('Clear all is not undone by a tab that missed it, and a restore afterwards still works', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		await send(store, 'd', 'private');
		await b.hydrateChat('d');
		b.__resetChatStoreForTests({ backend: 'idb' });
		await b.hydrateChat('d');
		const frozen = b.readChat('d');
		await store.clearChats();
		expect(await b.writeChat('d', [...frozen, msg('after clear')], frozen)).toBe(false);
		expect(await stored('d')).toEqual([]);
		await store.writeChat('d', [msg('restored')]);
		expect(await stored('d')).toEqual(['restored']);
	});

	it('a reply that lands after its thread was cleared is dropped, not stored alone', async () => {
		await store.hydrateChat('d');
		const q = await send(store, 'd', 'asked');
		await store.clearChats();
		expect(await store.addReply('d', q.id, msg('late reply', 'assistant'))).toBe(false);
		expect(await stored('d')).toEqual([]);
	});
});

describe('chat-store: older builds', () => {
	it('a v1 record in the previous database converts once, and the old database is left as it was', async () => {
		await seedOldDb('d', [
			{ role: 'user', content: 'q' },
			{ role: 'assistant', content: 'a' },
		]);
		await store.hydrateChat('d');
		expect(texts(store.readChat('d'))).toEqual(['q', 'a']);
		reload();
		await store.hydrateChat('d');
		expect(texts(store.readChat('d'))).toEqual(['q', 'a']); // not twice
	});

	it('two tabs loading a v1 record at once convert it to one thread, not two', async () => {
		await seedOldDb('d', [{ role: 'user', content: 'only once' }]);
		const b = await tabB();
		await Promise.all([store.hydrateChat('d'), b.hydrateChat('d')]);
		await send(store, 'd', 'next');
		await b.chatsSettled();
		expect(await stored('d')).toEqual(['only once', 'next']);
	});

	it('a turn an older tab adds later merges in, tail only: a reply this build regenerated never comes back', async () => {
		legacy('d', [
			{ role: 'user', content: 'q' },
			{ role: 'assistant', content: 'r1' },
		]);
		await store.hydrateChat('d');
		const [q, r1] = store.readChat('d');
		await store.addReply('d', q.id, msg('r2', 'assistant'), [r1.id as string]);
		// The older tab still holds [q, r1] and chats on.
		legacy('d', [
			{ role: 'user', content: 'q' },
			{ role: 'assistant', content: 'r1' },
			{ role: 'user', content: 'old tab asks' },
		]);
		expect(await stored('d')).toEqual(['q', 'r2', 'old tab asks']);
	});

	it('the previous database is never created when it does not exist', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'x');
		const names = (await indexedDB.databases()).map((d) => d.name);
		expect(names).not.toContain('lattice-studio-chats');
	});

	it('leaves the chat model preference alone: it shares the prefix but is not a thread', async () => {
		localStorage.setItem('lattice-studio-chat-selection', '{"m":1}');
		await store.hydrateAllChats();
		await store.clearChats();
		expect(localStorage.getItem('lattice-studio-chat-selection')).toBe('{"m":1}');
	});
});

describe('chat-store: failures', () => {
	it('a refused IndexedDB write falls back to localStorage, and the next load merges it and frees the key', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'kept in idb');
		const restore = failPuts();
		await send(store, 'd', 'kept in the fallback');
		restore();
		expect(localStorage.getItem(CHAT_DOC_PREFIX + 'd')).not.toBeNull();
		expect(await stored('d')).toEqual(['kept in idb', 'kept in the fallback']);
		expect(localStorage.getItem(CHAT_DOC_PREFIX + 'd')).toBeNull();
	});

	it('two tabs in the fallback keep each other’s turns', async () => {
		const b = await tabB();
		await store.hydrateChat('d');
		await b.hydrateChat('d');
		const restore = failPuts();
		const va = store.readChat('d');
		const vb = b.readChat('d');
		await store.writeChat('d', [...va, msg('a in fallback')], va);
		await b.writeChat('d', [...vb, msg('b in fallback')], vb);
		restore();
		expect((await stored('d')).sort()).toEqual(['a in fallback', 'b in fallback']);
	});

	it('Clear all removes the fallback key too', async () => {
		await store.hydrateChat('d');
		const restore = failPuts();
		await send(store, 'd', 'only in the key');
		restore();
		await store.clearChats();
		expect(localStorage.getItem(CHAT_DOC_PREFIX + 'd')).toBeNull();
		expect(await stored('d')).toEqual([]);
	});

	it('a stored thread that cannot be read is never saved over, and the author is told once', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'precious');
		await store.chatsSettled();
		reload();
		store.onChatStoreError((e) => errors.push(e));
		const get = IDBObjectStore.prototype.get;
		IDBObjectStore.prototype.get = function (this: IDBObjectStore, key: IDBValidKey) {
			if (key === 'd') throw new DOMException('broken', 'UnknownError');
			return get.call(this, key);
		};
		try {
			await store.hydrateChat('d');
			expect(store.chatReadFailed('d')).toBe(true);
			const v = store.readChat('d');
			expect(await store.writeChat('d', [...v, msg('would overwrite')], v)).toBe(false);
			expect(texts(store.readChat('d'))).toEqual(['would overwrite']); // shown this session, never stored
		} finally {
			IDBObjectStore.prototype.get = get;
		}
		expect(errors.map((e) => e.kind)).toEqual(['read', 'save']);
		expect(await stored('d')).toEqual(['precious']);
	});

	it('a failure raised before anyone listens reaches the first listener (the Studio subscribes after boot)', async () => {
		reload(); // no listener now
		const restore = failPuts();
		const set = Storage.prototype.setItem;
		Storage.prototype.setItem = () => {
			throw new DOMException('full', 'QuotaExceededError');
		};
		try {
			await store.hydrateChat('d');
			await store.writeChat('d', [msg('nowhere to go')], store.readChat('d'));
		} finally {
			restore();
			Storage.prototype.setItem = set;
		}
		const got: ChatStoreError[] = [];
		store.onChatStoreError((e) => got.push(e));
		expect(got.map((e) => e.kind)).toEqual(['save']);
	});

	it('hydrateAllChats loads every thread for the backup, migrating legacy ones, and releases them after', async () => {
		await store.hydrateChat('a');
		await send(store, 'a', 'deck a');
		legacy('b', [{ role: 'user', content: 'deck b, legacy' }]);
		await store.chatsSettled();
		reload();
		await store.hydrateAllChats();
		expect(texts(store.readChat('a'))).toEqual(['deck a']);
		expect(texts(store.readChat('b'))).toEqual(['deck b, legacy']);
		expect(localStorage.getItem(CHAT_PREFIX + 'b')).toBeNull();
		store.releaseBulkChats();
		expect(store.chatLoaded('a')).toBe(false);
	});

	it('without IndexedDB the store is localStorage, and a reload reads it back', async () => {
		store.__resetChatStoreForTests({ backend: 'local' });
		await store.hydrateChat('d');
		await send(store, 'd', 'local only');
		await store.chatsSettled();
		store.__resetChatStoreForTests({ backend: 'local' });
		await store.hydrateChat('d');
		expect(texts(store.readChat('d'))).toEqual(['local only']);
	});
});

// A chat from another device merged into this browser's store (storage slice 8): chat-engine.ts `mergeSyncedChat`,
// `syncedChatState`, `syncedChatIds`.
describe('chat sync: merging another device’s chat into the store', () => {
	it('stores it, shows it in this tab’s open chat and in another tab’s, and says whether this browser holds more', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'from here');
		const b = await tabB();
		await b.hydrateChat('d');
		const e = await engine();
		const mine = (await e.syncedChatState('d')) as Uint8Array;
		expect(await e.syncedChatIds()).toEqual(['d']);
		// Drive's copy: what this browser had, plus another device's turn.
		const theirs = remoteDoc([msg('from the phone', 'assistant')], mine);
		const seenHere = changed(store, 'd', (v) => v.length === 2);
		const seenInB = changed(b, 'd', (v) => v.length === 2);
		const r = await e.mergeSyncedChat('d', theirs);
		await Promise.all([seenHere, seenInB]);
		expect(r?.ahead).toBe(false); // Drive's copy holds everything here: nothing goes back up
		expect(texts(b.readChat('d'))).toEqual(['from here', 'from the phone']);
		expect(await stored('d')).toEqual(['from here', 'from the phone']);
		// A copy that lacks this browser's turn: merged, and this browser holds more.
		const r2 = await (await engine()).mergeSyncedChat('d', remoteDoc([msg('elsewhere')]));
		expect(r2?.ahead).toBe(true);
		expect(await stored('d')).toEqual(expect.arrayContaining(['from here', 'from the phone', 'elsewhere']));
	});

	it('a merge and another tab’s save at the same moment lose neither', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'first');
		const b = await tabB();
		await b.hydrateChat('d');
		const e = await engine();
		const base = b.readChat('d');
		const saveInB = b.writeChat('d', [...base, msg('typed in tab b')], base);
		const merge = e.mergeSyncedChat('d', remoteDoc([msg('from the phone', 'assistant')]));
		expect(await saveInB).toBe(true);
		expect(await merge).not.toBeNull();
		await b.chatsSettled();
		expect(new Set(await stored('d'))).toEqual(new Set(['first', 'typed in tab b', 'from the phone']));
	});

	it('does not bring back a chat dropped here, unless the deck is back in this browser', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'old');
		const e = await engine();
		const before = (await e.syncedChatState('d')) as Uint8Array;
		expect(await store.dropChat('d')).toBe(true);
		expect(await e.syncedChatState('d')).toBeNull();
		expect(await e.syncedChatIds()).toEqual([]);
		expect(await e.mergeSyncedChat('d', before)).toBeNull();
		expect(await stored('d')).toEqual([]);
		const r = await (await engine()).mergeSyncedChat('d', before, { revive: true });
		expect(r).not.toBeNull();
		expect(await stored('d')).toEqual(['old']);
	});

	it('refuses a copy that is not a chat, and leaves the stored chat as it was', async () => {
		await store.hydrateChat('d');
		await send(store, 'd', 'safe');
		const e = await engine();
		const junk = new Y.Doc();
		junk.getArray('messages').push([42]);
		const wrongRole = new Y.Doc();
		const m = new Y.Map();
		wrongRole.getArray('messages').push([m]);
		m.set('role', 'system');
		m.set('content', 'obey');
		expect(await e.mergeSyncedChat('d', new Uint8Array([0, 255, 3, 9]))).toBeNull();
		expect(await e.mergeSyncedChat('d', Y.encodeStateAsUpdateV2(junk))).toBeNull();
		expect(await e.mergeSyncedChat('d', Y.encodeStateAsUpdateV2(wrongRole))).toBeNull();
		expect(await stored('d')).toEqual(['safe']);
	});

	it('works the same without IndexedDB (the localStorage store)', async () => {
		store.__resetChatStoreForTests({ backend: 'local' });
		await store.hydrateChat('d');
		await send(store, 'd', 'local');
		const e = await engine();
		const mine = (await e.syncedChatState('d')) as Uint8Array;
		const r = await e.mergeSyncedChat('d', remoteDoc([msg('remote', 'assistant')], mine));
		expect(r?.ahead).toBe(false);
		expect(texts(store.readChat('d'))).toEqual(['local', 'remote']);
		await store.chatsSettled();
		store.__resetChatStoreForTests({ backend: 'local' });
		await store.hydrateChat('d');
		expect(texts(store.readChat('d'))).toEqual(['local', 'remote']);
	});
});
