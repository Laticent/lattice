// A chat from another device merged into this browser's store (storage slice 8): chat-engine.ts `mergeSyncedChat`,
// `syncedChatState`, `syncedChatIds`. The chat store's own harness: fake IndexedDB, a second tab as a second copy of the
// module, a real BroadcastChannel between them, and every wait on a signal (HARD RULE #32).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { applyDiff, messagesOf, newMessageId, viewOf, type Yjs } from './chat-doc';
import * as ownEngine from './chat-engine';
import * as store from './chat-store';
import type { ChatMessage } from './studio-store';

type Store = typeof store;
const Ym = Y as unknown as Yjs;
const msg = (content: string, role: ChatMessage['role'] = 'user'): ChatMessage => ({ id: newMessageId(), role, content });
const texts = (list: readonly ChatMessage[]) => list.map((m) => m.content);
/** This tab's engine: imported statically, so it is the copy chat-store.ts loads (a later `vi.resetModules()` makes new ones). */
const engine = async () => ownEngine;

/** Another device's chat for the deck, built from `base` (a state it already holds) plus `add`. */
function remoteDoc(add: ChatMessage[], base?: Uint8Array): Uint8Array {
	const d = new Y.Doc();
	if (base) Y.applyUpdateV2(d, base);
	const view = viewOf(messagesOf(d as never), new WeakMap());
	applyDiff(Ym, d as never, [...view, ...add], { base: view });
	return Y.encodeStateAsUpdateV2(d);
}
async function send(s: Store, deckId: string, content: string): Promise<void> {
	const base = s.readChat(deckId);
	expect(await s.writeChat(deckId, [...base, msg(content)], base)).toBe(true);
}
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
async function stored(deckId: string): Promise<string[]> {
	await store.chatsSettled();
	store.__resetChatStoreForTests({ backend: 'idb' });
	await store.hydrateChat(deckId);
	return texts(store.readChat(deckId));
}
const tabs: Store[] = [];
async function tabB(): Promise<Store> {
	vi.resetModules();
	const b = (await import('./chat-store')) as Store;
	b.__resetChatStoreForTests({ backend: 'idb' });
	tabs.push(b);
	return b;
}

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory();
	localStorage.clear();
	store.__resetChatStoreForTests({ backend: 'idb' });
});
afterEach(async () => {
	await store.chatsSettled();
	for (const t of tabs.splice(0)) {
		await t.chatsSettled();
		t.__resetChatStoreForTests();
	}
	store.__resetChatStoreForTests();
});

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
