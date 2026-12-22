// Chats on every device (storage slice 8; engineering/decisions/2026-11-22-local-first-drive-storage.md §6.1, §6.3).
// The engine is lib/drive-sync/engine.ts; this module is its chat `MergeHooks`. Loaded only by the tab that syncs
// (drive-sync.ts), so only behind the Drive flag, and never at boot.
//
// THE FILE. Each deck's chat is one Yjs document (chat-engine.ts, #4417), stored in IndexedDB. The tab that syncs
// mirrors its state to the vault as `.lattice/chats/<deck-id>.yjs`, which syncs. Every device writes that one path,
// so the engine merges it instead of letting the last upload win: a copy from Drive is applied to the stored chat
// (`mergeSyncedChat`, in one transaction), and the merged state goes back up only when it holds something Drive's copy
// lacks. Yjs merges by design, so there is no conflict to ask about (§6.3, Conflicts: "Chats").
//
// WHICH CHATS TO MIRROR. The first publish after the engine starts compares every stored chat with its vault file.
// After that, only the chats some tab of this browser changed: every tab announces its changes on the chat channel
// (`CHAT_CHANNEL`), and this module listens on it.
//
// A COPY FROM DRIVE IS UNTRUSTED. Anyone with the Drive folder can write it. It is refused whole when it is past
// `CHAT_SYNC_MAX_BYTES`, does not decode, or is not a chat (`chat-doc.ts` `chatDocOk`); the deck id comes from the
// checked path. A refused copy changes nothing here, and this device's own state goes up in its place.
//
// DELETES. A deck deleted here drops its chat (studio-store `deleteDeck`), so the next publish removes the vault file
// and the engine moves Drive's copy to the trash. A deck another device deleted (its tombstone) drops it here too
// (`dropDeck`). A chat dropped here is never revived from Drive unless the deck is back in this browser's list.

import type { MergeHooks } from '@/lib/drive-sync/engine';
import { CHAT_RE, chatPath } from '@/lib/drive-sync/scope';
import type { VaultHandle } from '@/lib/vault/types';

/** A chat file past this is refused (a real chat of 4,000 sessions is about 450 KB; chat-threads-crdt.md §11.4). */
export const CHAT_SYNC_MAX_BYTES = 16 * 1024 * 1024;

/** What chat-sync needs from the chat store (chat-engine.ts in the app; an in-memory one in the engine's tests). */
export interface ChatSyncStore {
	/** Every deck with a stored chat. */
	ids(): Promise<string[]>;
	/** A deck's stored chat state, or null when it has none or it was dropped. */
	state(deckId: string): Promise<Uint8Array | null>;
	/** Merge a copy from Drive; null when refused or dropped here (see `mergeSyncedChat`). */
	merge(deckId: string, remote: Uint8Array): Promise<{ state: Uint8Array; ahead: boolean } | null>;
	/** Another device deleted the deck: drop its chat here. */
	drop(deckId: string): Promise<void>;
	/** Call `fn` with a deck id whenever a tab of this browser changes that deck's chat, or null when every chat may have
	 *  changed (Clear all). Returns the unsubscribe. */
	watch(fn: (deckId: string | null) => void): () => void;
}

async function sha(bytes: Uint8Array): Promise<string> {
	const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
	return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function chatSyncHooks(vault: VaultHandle, store: ChatSyncStore): MergeHooks & { stop(): void } {
	let all = true;
	const dirty = new Set<string>();
	/** Per deck: the sha256 of the stored state the vault file last mirrored, so an unchanged chat is never rewritten. */
	const mirrored = new Map<string, string>();
	const stop = store.watch((id) => {
		if (id === null) all = true;
		else dirty.add(id);
	});

	async function publishOne(id: string): Promise<void> {
		const path = chatPath(id);
		const state = await store.state(id);
		if (!state) {
			// Dropped or cleared here: the vault file goes, and the engine trashes Drive's copy.
			mirrored.delete(id);
			await vault.remove(path, { trash: false }).catch(() => {}); // not there: nothing to do
			return;
		}
		const h = await sha(state);
		if (mirrored.get(id) === h) return;
		const cur = await vault
			.read(path)
			.then(async (b) => sha(new Uint8Array(await b.arrayBuffer())))
			.catch(() => null);
		if (cur !== h) await vault.write(path, state);
		mirrored.set(id, h);
	}

	return {
		owns: (path) => CHAT_RE.test(path),
		async publish() {
			let ids: string[];
			if (all) {
				all = false;
				dirty.clear();
				const listed = await vault.list('.lattice/chats').catch(() => []);
				const inVault = listed.filter((e) => !e.deleted).map((e) => CHAT_RE.exec(e.path)?.[1]);
				ids = [...new Set([...(await store.ids()), ...inVault.filter((x): x is string => !!x)])];
			} else {
				ids = [...dirty];
				dirty.clear();
			}
			for (const id of ids) {
				try {
					await publishOne(id);
				} catch {
					dirty.add(id); // tried again next cycle
				}
			}
		},
		async merge(path, remote) {
			const id = CHAT_RE.exec(path)?.[1];
			if (!id || remote.byteLength > CHAT_SYNC_MAX_BYTES) {
				if (id) console.warn(`chat-sync: the chat file for ${id} in Drive is over ${CHAT_SYNC_MAX_BYTES} bytes; it was not merged`);
				return null;
			}
			const r = await store.merge(id, remote);
			if (!r) return null;
			// The vault file now mirrors this state (the merged one, or Drive's copy, which holds as much).
			mirrored.set(id, await sha(r.state));
			return { bytes: r.state, ahead: r.ahead };
		},
		async dropDeck(id) {
			await store.drop(id);
			mirrored.delete(id);
			await vault.remove(chatPath(id), { trash: false }).catch(() => {});
		},
		stop,
	};
}

/** The app's store: chat-engine.ts, with a deck's dropped chat revived only when the deck is in this browser's list. */
export async function studioChatSyncStore(deckExists: (id: string) => boolean): Promise<ChatSyncStore> {
	const e = await import('./chat-engine');
	return {
		ids: () => e.syncedChatIds(),
		state: (id) => e.syncedChatState(id),
		merge: (id, remote) => e.mergeSyncedChat(id, remote, { revive: deckExists(id) }),
		drop: (id) => e.dropChat(id).then(() => undefined),
		watch(fn) {
			if (typeof BroadcastChannel === 'undefined') return () => {};
			// A second channel object in this tab hears this tab's own changes too (a channel delivers to every other object).
			const ch = new BroadcastChannel(e.CHAT_CHANNEL);
			ch.onmessage = (ev: MessageEvent) => {
				const m = ev.data as { deckId?: unknown; drop?: unknown; all?: unknown } | null;
				if (!m || typeof m !== 'object') return;
				if (m.all) fn(null);
				else if (typeof m.drop === 'string') fn(m.drop);
				else if (typeof m.deckId === 'string') fn(m.deckId);
			};
			return () => ch.close();
		},
	};
}
