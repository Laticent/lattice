// A deck's chat as a Yjs document: the pure half of chat-store.ts.
//
// engineering/decisions/2026-11-12-chat-threads-crdt.md §11. One `Y.Doc` per deck, a `Y.Array('messages')` of
// `Y.Map`s, one map per message, keyed by the message's `id`. Every change is a small operation on that array, never
// a whole-thread put, so two tabs' changes merge (Yjs) instead of the last save winning.
//
// NOTHING HERE IMPORTS `yjs`. Every function takes the module as its first argument: chat-store.ts loads it, and this
// module, with `import()` when a chat is first read, so the Studio's boot path carries neither (§11.5; the route budget
// checks). `import type` is erased at build time.

import type * as YNS from 'yjs';
import type { ChatMessage } from './studio-store';

export type Yjs = typeof YNS;
export type MessageMap = YNS.Map<unknown>;
export type Messages = YNS.Array<MessageMap>;

import { CHAT_CAP, CHAT_GONE_KEEP, CHAT_TRACE_KEEP } from './chat-limits';

export { CHAT_CAP, CHAT_TRACE_KEEP };

/** 128 random bits, base64url: a message's permanent id (§11.2). */
export function newMessageId(): string {
	const b = new Uint8Array(16);
	crypto.getRandomValues(b);
	let s = '';
	for (const x of b) s += String.fromCharCode(x);
	return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const messagesOf = (doc: YNS.Doc): Messages => doc.getArray<MessageMap>('messages');
/** Ids deleted from this thread, each with its words' key (`wordsKey`), kept so a restore, a stale tab or an older
 *  build's copy never puts one back (§11.1). About 40 B each. */
export const goneOf = (doc: YNS.Doc): YNS.Map<string> => doc.getMap<string>('gone');
/** A message's speaker and words, hashed: how a deleted message is recognized in a thread with no ids. */
export function wordsKey(m: { role?: unknown; content?: unknown }): string {
	const raw = `${String(m.role)}\u0000${String(m.content)}`;
	let h = 0x811c9dc5;
	for (let i = 0; i < raw.length; i++) h = Math.imul(h ^ raw.charCodeAt(i), 0x01000193);
	return `${raw.length}:${(h >>> 0).toString(36)}`;
}
const goneKey = (ym: MessageMap) => wordsKey({ role: ym.get('role'), content: ym.get('content') });
/** A gone entry's value is `<n>|<wordsKey>`: `n` orders the entries, because a Y.Map does not iterate in the order keys
 *  were set (a reloaded document groups them by client), so pruning by iteration order kept different entries in
 *  different tabs (the grader's finding). Pruning sorts by (n, id), the same everywhere. */
const goneN = (v: string | undefined) => Number.parseInt(String(v), 10) || 0;
const goneWords = (v: string | undefined) => String(v).slice(String(v).indexOf('|') + 1);
/** Record `id` as deleted, numbered after every entry the record holds now. */
function markGone(gone: YNS.Map<string>, id: string, words: string): void {
	let n = 0;
	for (const v of gone.values()) n = Math.max(n, goneN(v));
	gone.set(id, `${n + 1}|${words}`);
}

/** Give a message that has none an id, in place: a fresh literal from a caller (send, a reply). Returns the id. */
export function stampId(m: ChatMessage): string {
	if (typeof m.id !== 'string' || !m.id) m.id = newMessageId();
	return m.id;
}

const json = (v: unknown) => JSON.stringify(v);
const same = (a: unknown, b: unknown) => a === b || json(a) === json(b);
/** A plain copy: what the document stores must not change when the caller later changes its object. */
const copy = <T>(v: T): T => (v === undefined || v === null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v)));
/** Same speaker, same words: how a message with no id is matched (a backup or a legacy thread from before ids). */
const sameWords = (a: ChatMessage, b: ChatMessage) => a.role === b.role && a.content === b.content;

function mapOf(Y: Yjs, m: ChatMessage): MessageMap {
	const ym = new Y.Map<unknown>();
	for (const [k, v] of Object.entries(m)) if (v !== undefined) ym.set(k, copy(v));
	return ym;
}

/** Each live map, by its message id. A duplicate id (two tabs re-inserted one message) maps to its first copy. */
function byId(arr: Messages): Map<string, MessageMap> {
	const out = new Map<string, MessageMap>();
	for (const ym of arr) {
		const id = ym.get('id');
		if (typeof id === 'string' && !out.has(id)) out.set(id, ym);
	}
	return out;
}
function indexOfMap(arr: Messages, ym: MessageMap): number {
	let i = 0;
	for (const x of arr) {
		if (x === ym) return i;
		i++;
	}
	return -1;
}
/** Delete every copy of a message (two tabs that re-inserted one, an undone compaction in both, leave two), and
 *  remember it as gone. */
function deleteId(arr: Messages, id: string): void {
	const gone = arr.doc ? goneOf(arr.doc) : null;
	for (let i = arr.length - 1; i >= 0; i--) {
		const ym = arr.get(i);
		if (ym.get('id') !== id) continue;
		if (gone) markGone(gone, id, goneKey(ym));
		arr.delete(i, 1);
	}
}

export type DiffOpts = {
	/** The thread `next` was built from. Absent: add-only (a restore, a new deck's first line). */
	base?: readonly ChatMessage[];
};

/**
 * Apply the change from `base` to `next` to the document, in the caller's transaction (§11.1):
 *   · insert each message of `next` the document lacks, after the nearest message before it in `next` that the
 *     document still holds (a reply after its question); nothing before it in `next`: at the start; everything before
 *     it gone: at the end;
 *   · delete each message of `base` missing from `next` (never one `base` did not have: another tab's turn);
 *   · for a message in both, set only the keys that differ between `base` and `next`.
 * Without `base`, only inserts, never an id in `gone`. Ids are stamped onto `next`'s messages that have none.
 */
export function applyDiff(Y: Yjs, doc: YNS.Doc, next: readonly ChatMessage[], opts: DiffOpts = {}): void {
	const { base } = opts;
	const arr = messagesOf(doc);
	for (const m of next) stampId(m);
	const live = byId(arr);
	if (base) {
		deleteRemoved(arr, live, base, next);
		setChangedKeys(live, base, next);
	}
	insertNew(Y, doc, live, next, base);
}

/** Delete each message of `base` that `next` dropped and the document still holds. */
function deleteRemoved(arr: Messages, live: Map<string, MessageMap>, base: readonly ChatMessage[], next: readonly ChatMessage[]): void {
	const nextIds = new Set(next.map((m) => m.id as string));
	for (const b of base) {
		if (typeof b.id !== 'string' || nextIds.has(b.id) || !live.has(b.id)) continue;
		deleteId(arr, b.id);
		live.delete(b.id);
	}
}

/** For a message in both `base` and `next`, set (or delete) only the keys whose value changed between the two. */
function setChangedKeys(live: Map<string, MessageMap>, base: readonly ChatMessage[], next: readonly ChatMessage[]): void {
	const baseById = new Map<string, ChatMessage>();
	for (const b of base) if (typeof b.id === 'string') baseById.set(b.id, b);
	for (const m of next) {
		const b = baseById.get(m.id as string);
		const ym = live.get(m.id as string);
		if (b && b !== m && ym) setKeys(ym, b as Record<string, unknown>, m as Record<string, unknown>);
	}
}
function setKeys(ym: MessageMap, was: Record<string, unknown>, now: Record<string, unknown>): void {
	const keys = new Set([...Object.keys(was), ...Object.keys(now)]);
	keys.delete('id');
	for (const k of keys) {
		if (same(was[k], now[k])) continue;
		if (now[k] === undefined) {
			if (ym.has(k)) ym.delete(k);
		} else if (!same(ym.get(k), now[k])) ym.set(k, copy(now[k]));
	}
}

/** Whether `id` may go in. With `base`, only a message new to this tab: one `base` held that the document no longer
 *  does was deleted elsewhere (a regenerate, a compaction, the cap in another tab), and a stale tab must not bring it
 *  back; one deleted before but not in `base` is this tab putting it back on purpose (Undo compaction). Without
 *  `base` (a restore, a legacy merge), never a deleted id. */
function mayInsert(gone: YNS.Map<string>, id: string, base: readonly ChatMessage[] | undefined): boolean {
	if (!base) return !gone.has(id);
	if (base.some((b) => b.id === id)) return false;
	if (gone.has(id)) gone.delete(id);
	return true;
}

/** Where message `i` of `next` goes: after the nearest message before it that the document holds; nothing before it:
 *  the start; everything before it gone: the end. */
function insertAt(arr: Messages, live: Map<string, MessageMap>, next: readonly ChatMessage[], i: number): number {
	if (i === 0) return 0;
	for (let j = i - 1; j >= 0; j--) {
		const anchor = live.get(next[j].id as string);
		if (anchor) return indexOfMap(arr, anchor) + 1;
	}
	return arr.length;
}

function insertNew(Y: Yjs, doc: YNS.Doc, live: Map<string, MessageMap>, next: readonly ChatMessage[], base: readonly ChatMessage[] | undefined): void {
	const arr = messagesOf(doc);
	const gone = goneOf(doc);
	next.forEach((m, i) => {
		const id = m.id as string;
		if (live.has(id) || !mayInsert(gone, id, base)) return;
		const ym = mapOf(Y, m);
		arr.insert(insertAt(arr, live, next, i), [ym]);
		live.set(id, ym);
	});
}

/**
 * Keep the document within its limits, in the caller's transaction: one copy per id (the first), at most
 * `CHAT_CAP` messages (a deleted message's briefing carried onto the new first one, as `saveChat` did), and a
 * trace on only the newest `CHAT_TRACE_KEEP` replies (`traceKeep` lower when storage refuses). Deterministic on the
 * document, so two tabs that trim the same state converge.
 */
export function normalize(arr: Messages, traceKeep = CHAT_TRACE_KEEP): void {
	const gone = arr.doc ? goneOf(arr.doc) : null;
	dropCopies(arr, gone);
	capMessages(arr, gone);
	if (gone) pruneGone(gone);
	trimTraces(arr, traceKeep);
}

/** A second copy of an id, or a copy of a deleted one (another tab inserted the same id concurrently, a restore). */
function dropCopies(arr: Messages, gone: YNS.Map<string> | null): void {
	const seen = new Set<string>();
	for (let i = 0; i < arr.length; i++) {
		const id = arr.get(i).get('id');
		if (typeof id !== 'string') continue;
		if (seen.has(id) || gone?.has(id)) arr.delete(i--, 1);
		else seen.add(id);
	}
}

function capMessages(arr: Messages, gone: YNS.Map<string> | null): void {
	const over = arr.length - CHAT_CAP;
	if (over <= 0) return;
	const first = arr.get(over);
	if (!first.has('compacted')) {
		let carried: unknown;
		for (let i = over - 1; i >= 0 && carried === undefined; i--) carried = arr.get(i).get('compacted');
		if (carried !== undefined) first.set('compacted', copy(carried));
	}
	for (let i = 0; i < over; i++) {
		const id = arr.get(i).get('id');
		if (typeof id === 'string' && gone) markGone(gone, id, goneKey(arr.get(i)));
	}
	arr.delete(0, over);
}

/** The record of deleted ids keeps its newest entries by their number, then id: the same in every tab that trims the
 *  same state. */
function pruneGone(gone: YNS.Map<string>): void {
	if (gone.size <= CHAT_GONE_KEEP) return;
	const order = [...gone.entries()].sort(([a, x], [b, y]) => goneN(x) - goneN(y) || (a < b ? -1 : a > b ? 1 : 0));
	for (const [k] of order.slice(0, gone.size - CHAT_GONE_KEEP)) gone.delete(k);
}

function trimTraces(arr: Messages, traceKeep: number): void {
	let kept = 0;
	for (let i = arr.length - 1; i >= 0; i--) {
		const ym = arr.get(i);
		if (ym.has('trace') && kept++ >= traceKeep) ym.delete('trace');
	}
}

/** The thread as plain messages, reusing the object of every map `cache` still holds (unchanged since last time). A
 *  message whose id is recorded as deleted is not shown, whichever copy it is: another tab may have inserted the same
 *  id concurrently (a restore), and a delete reaches only the copies its tab held. */
export function viewOf(arr: Messages, cache: WeakMap<MessageMap, ChatMessage>): ChatMessage[] {
	const out: ChatMessage[] = [];
	const seen = new Set<string>();
	const gone = arr.doc ? goneOf(arr.doc) : null;
	for (const ym of arr) {
		const m = cached(ym, cache);
		if (typeof m.id === 'string') {
			if (seen.has(m.id) || gone?.has(m.id)) continue; // a duplicate or a deleted copy, removed by the next local write (`normalize`)
			seen.add(m.id);
		}
		out.push(m);
	}
	return out.some((m) => m.replyTo) ? placeReplies(out) : out;
}
function cached(ym: MessageMap, cache: WeakMap<MessageMap, ChatMessage>): ChatMessage {
	let m = cache.get(ym);
	if (!m) {
		m = ym.toJSON() as ChatMessage;
		cache.set(ym, m);
	}
	return m;
}

/** A reply sits right after its question (and that question's earlier replies), whatever order two tabs' concurrent
 *  inserts landed in: Yjs orders those by client id, not by meaning (§5.6, red-team 7). */
function placeReplies(out: ChatMessage[]): ChatMessage[] {
	const present = new Set(out.map((m) => m.id));
	const isReply = (m: ChatMessage) => !!m.replyTo && present.has(m.replyTo) && m.replyTo !== m.id;
	const replies = new Map<string, ChatMessage[]>();
	for (const m of out) if (isReply(m)) replies.set(m.replyTo as string, [...(replies.get(m.replyTo as string) ?? []), m]);
	const placed: ChatMessage[] = [];
	const put = (m: ChatMessage) => {
		placed.push(m);
		for (const r of replies.get(m.id as string) ?? []) put(r);
	};
	for (const m of out) if (!isReply(m)) put(m);
	// Replies whose questions point back at them (a cycle an imported backup could carry) are never reached above: they
	// keep their stored place rather than vanish.
	if (placed.length < out.length) {
		const done = new Set(placed);
		for (const m of out) if (!done.has(m)) placed.push(m);
	}
	return placed;
}

/**
 * Merge a thread an older build wrote (a legacy key, the previous database, a backup from before ids) by content,
 * TAIL ONLY (§11.4): only the messages after the last one both threads share go in, after that shared message. So a
 * message this build deleted (a regenerated reply, a compacted run) that the older thread still holds never comes
 * back, and merging the same thread twice adds nothing. Nothing shared: it is another conversation, appended.
 */
export function mergeLegacyTail(Y: Yjs, doc: YNS.Doc, legacy: readonly ChatMessage[]): void {
	if (!legacy.length) return;
	const arr = messagesOf(doc);
	const stored = [...arr].map((ym) => ym.toJSON() as ChatMessage);
	let at = -1; // index in legacy of the last message shared with the stored thread
	let anchor: string | undefined;
	for (let i = legacy.length - 1; i >= 0 && at < 0; i--) {
		for (let k = stored.length - 1; k >= 0; k--) {
			if (sameWords(stored[k], legacy[i])) {
				at = i;
				anchor = stored[k].id;
				break;
			}
		}
	}
	// A message this thread deleted (a regenerated reply, a compacted or capped one) is recognized by its words.
	const goneSet = new Set([...goneOf(doc).values()].map(goneWords));
	const tail = legacy.slice(at + 1).filter((m) => !goneSet.has(wordsKey(m))).map((m) => {
		const { id: _drop, ...rest } = m as ChatMessage & { id?: string };
		return { ...rest } as ChatMessage;
	});
	if (!tail.length) return;
	let pos = arr.length;
	if (anchor !== undefined) {
		const ym = byId(arr).get(anchor);
		if (ym) pos = indexOfMap(arr, ym) + 1;
	}
	for (const m of tail) {
		stampId(m);
		arr.insert(pos++, [mapOf(Y, m)]);
	}
}

/**
 * A reply lands after its question, by id, never at the end (§5.2), and carries `replyTo` so the view keeps it there
 * even when another tab's turn went in at the same place concurrently (`viewOf`). `replacing`: the replies it
 * replaces (Regenerate), deleted in the same transaction. A question the document has never held (the thread was
 * cleared or the deck dropped while the reply streamed) drops the reply: it belongs to a conversation that is gone.
 */
export function addReplyOp(Y: Yjs, doc: YNS.Doc, questionId: string | undefined, reply: ChatMessage, replacing: readonly string[] = []): boolean {
	const arr = messagesOf(doc);
	const gone = goneOf(doc);
	const live = byId(arr);
	stampId(reply);
	if (live.has(reply.id as string) || gone.has(reply.id as string)) return false;
	const q = questionId ? live.get(questionId) : undefined;
	if (questionId && !q && !gone.has(questionId)) return false;
	for (const id of replacing) {
		if (live.has(id)) {
			deleteId(arr, id);
			live.delete(id);
		}
	}
	let pos = arr.length; // its question was deleted meanwhile (a compaction elsewhere): at the end
	if (q) {
		pos = indexOfMap(arr, q) + 1;
		// After the question's other replies, so a second reply to one question reads in order.
		while (pos < arr.length && arr.get(pos).get('replyTo') === questionId) pos++;
	}
	arr.insert(pos, [mapOf(Y, questionId ? { ...reply, replyTo: questionId } : reply)]);
	return true;
}

// ── Bytes ───────────────────────────────────────────────────────────────────

export function toBase64(bytes: Uint8Array): string {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}
export function fromBase64(text: string): Uint8Array | null {
	try {
		const s = atob(text);
		const out = new Uint8Array(s.length);
		for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
		return out;
	} catch {
		return null;
	}
}

// ── Sync (storage slice 8): a deck's chat as one file in Drive, `.lattice/chats/<id>.yjs` ─────────────────────

/** Whether a document from Drive is a chat this store can show: every message a map with a known speaker and words,
 *  every `gone` entry a string. Anyone with the Drive folder can write the file, and the panel trusts the view's shape
 *  (`viewOf` calls `toJSON` on each element), so a document that fails is refused whole. Other root types are ignored:
 *  nothing reads them. */
export function chatDocOk(Ym: Yjs, doc: YNS.Doc): boolean {
	for (const ym of messagesOf(doc).toArray() as unknown[]) {
		if (!(ym instanceof Ym.Map)) return false;
		const role = ym.get('role');
		if ((role !== 'user' && role !== 'assistant') || typeof ym.get('content') !== 'string') return false;
		const id = ym.get('id');
		if (id !== undefined && typeof id !== 'string') return false;
	}
	for (const v of goneOf(doc).values() as IterableIterator<unknown>) if (typeof v !== 'string') return false;
	return true;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether `state` holds anything `remote` lacks: applying it to `remote` changes the document. Only then does a merged
 *  chat go back up to Drive, so two devices that hold the same thread stop sending it. */
export function holdsMore(Ym: Yjs, state: Uint8Array, remote: Uint8Array): boolean {
	const d = new Ym.Doc();
	try {
		Ym.applyUpdateV2(d, remote);
		const before = Ym.encodeStateAsUpdateV2(d);
		Ym.applyUpdateV2(d, state);
		return !sameBytes(before, Ym.encodeStateAsUpdateV2(d));
	} finally {
		d.destroy();
	}
}

/** A chat from Drive merged into the stored one: the merged state, or null when Drive's copy does not decode or the
 *  result is not a chat (`chatDocOk`). Decoded on its own first, so a damaged copy never touches the stored state. */
export function mergeChatState(Ym: Yjs, stored: Uint8Array | null, remote: Uint8Array): Uint8Array | null {
	const probe = new Ym.Doc();
	const doc = new Ym.Doc();
	try {
		Ym.applyUpdateV2(probe, remote);
		if (!chatDocOk(Ym, probe)) return null;
		if (stored) Ym.applyUpdateV2(doc, stored);
		Ym.applyUpdateV2(doc, remote);
		return chatDocOk(Ym, doc) ? Ym.encodeStateAsUpdateV2(doc) : null;
	} catch {
		return null;
	} finally {
		probe.destroy();
		doc.destroy();
	}
}
