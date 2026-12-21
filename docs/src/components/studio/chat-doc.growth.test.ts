// How big a deck's chat document grows over many sessions (engineering/decisions/2026-11-12-chat-threads-crdt.md
// §11.4; the inversion lens's "the document grows with every page load"). Every page load is a new Yjs client, and the
// state keeps a little for each, plus the record of deleted ids (chat-doc.ts `goneOf`, bounded by CHAT_GONE_KEEP).
// 1,000 sessions, each adding a turn, flagging the reply and running into the cap. The state grows LINEARLY with
// sessions, about 100 B each (measured: 140 KB at 1,000, 241 KB at 2,000, 443 KB at 4,000; the grader's run), so this
// pins the slope with a ceiling over the measurement, not a guess. A change that makes it grow faster fails here.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { addReplyOp, applyDiff, goneOf, type MessageMap, messagesOf, newMessageId, normalize, viewOf } from './chat-doc';
import { CHAT_CAP, CHAT_GONE_KEEP } from './chat-limits';
import type { ChatMessage } from './studio-store';

/** The stored state's bytes after `sessions` page loads of chatting. */
function grow(sessions: number): { bytes: number; live: number; gone: number; json: number } {
	let state = Y.encodeStateAsUpdateV2(new Y.Doc());
	let doc = new Y.Doc();
	for (let s = 0; s < sessions; s++) {
		doc = new Y.Doc(); // a new page load: a new client id
		Y.applyUpdateV2(doc, state);
		const cache = new WeakMap<MessageMap, ChatMessage>();
		const view = viewOf(messagesOf(doc), cache);
		const q: ChatMessage = { id: newMessageId(), role: 'user', content: `question ${s} ${'x'.repeat(200)}` };
		doc.transact(() => {
			applyDiff(Y, doc, [...view, q], { base: view });
			normalize(messagesOf(doc));
		});
		doc.transact(() => {
			addReplyOp(Y, doc, q.id, { id: newMessageId(), role: 'assistant', content: `reply ${s} ${'y'.repeat(600)}` });
			normalize(messagesOf(doc));
		});
		const after = viewOf(messagesOf(doc), cache);
		const r = after.at(-1) as ChatMessage;
		doc.transact(() => applyDiff(Y, doc, after.map((m) => (m === r ? { ...m, applied: true } : m)), { base: after }));
		state = Y.encodeStateAsUpdateV2(doc);
	}
	const view = viewOf(messagesOf(doc), new WeakMap<MessageMap, ChatMessage>());
	return { bytes: state.byteLength, live: view.length, gone: goneOf(doc).size, json: JSON.stringify(view).length };
}

describe('a chat document over many sessions', () => {
	// Measured 2026-12-20: 144,254 B (about 100 B a session, mostly Yjs's record of each client; the deleted-id record is
	// about 12 KB of it). 192 KB leaves room for noise, not for a record that grows without bound: that fails the
	// deleted-id assertion first.
	it('grows about 100 B a session: 1,000 sessions keep the newest 60 messages, at most CHAT_GONE_KEEP deleted ids, under 192 KB', () => {
		const r = grow(1000);
		console.log(`1,000 sessions: ${r.bytes} B of state for ${r.live} messages (${r.json} characters as JSON), ${r.gone} deleted ids remembered`);
		expect(r.live).toBe(CHAT_CAP);
		expect(r.gone).toBeLessThanOrEqual(CHAT_GONE_KEEP);
		expect(r.bytes).toBeLessThan(192 * 1024);
	}, 120_000);
});

describe('the record of deleted ids keeps its newest entries, the same in every tab', () => {
	/** A document with `n` messages from `client`, then all of them deleted (each recorded as gone). */
	function deleteMany(doc: Y.Doc, prefix: string, n: number): void {
		const msgs: ChatMessage[] = Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, role: 'user', content: `${prefix} ${i}` }));
		doc.transact(() => applyDiff(Y, doc, msgs));
		const view = viewOf(messagesOf(doc), new WeakMap<MessageMap, ChatMessage>());
		doc.transact(() => applyDiff(Y, doc, [], { base: view }));
	}
	const sync = (a: Y.Doc, b: Y.Doc) => Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a, Y.encodeStateVector(b)));

	it.each([
		[5, 9],
		[9, 5],
	])('a reloaded tab keeps the newest deletion, whichever client made it (old client %i, newer client %i)', (older, newer) => {
		// A reloaded document iterates a Y.Map's keys grouped by client, not in the order they were set: one of these two
		// orders puts the newest deletion first.
		const a = new Y.Doc();
		a.clientID = older;
		const b = new Y.Doc();
		b.clientID = newer;
		deleteMany(a, 'old', CHAT_GONE_KEEP);
		sync(a, b);
		deleteMany(b, 'recent', 1);
		const reloaded = new Y.Doc();
		Y.applyUpdateV2(reloaded, Y.encodeStateAsUpdateV2(b));
		reloaded.transact(() => normalize(messagesOf(reloaded)));
		expect(goneOf(reloaded).size).toBe(CHAT_GONE_KEEP);
		expect(goneOf(reloaded).has('recent0'), 'the newest deletion lost its guard').toBe(true);
		expect(goneOf(reloaded).has('old0'), 'the oldest deletion should be the one let go').toBe(false);
	});

	it('two tabs that trim the same state keep the same entries', () => {
		const d = new Y.Doc();
		d.clientID = 1;
		const e = new Y.Doc();
		e.clientID = 2;
		deleteMany(d, 'd', 600);
		deleteMany(e, 'e', 600);
		sync(d, e);
		sync(e, d);
		d.transact(() => normalize(messagesOf(d)));
		e.transact(() => normalize(messagesOf(e)));
		expect([...goneOf(d).keys()].sort()).toEqual([...goneOf(e).keys()].sort());
		sync(d, e);
		sync(e, d);
		expect(goneOf(d).size).toBe(CHAT_GONE_KEEP);
		expect(goneOf(e).size).toBe(CHAT_GONE_KEEP);
	});

	it('a reply whose question points back at it (an imported cycle) still shows', () => {
		const doc = new Y.Doc();
		doc.transact(() =>
			applyDiff(Y, doc, [
				{ id: 'a', role: 'assistant', content: 'one', replyTo: 'b' },
				{ id: 'b', role: 'assistant', content: 'two', replyTo: 'a' },
			]),
		);
		expect(viewOf(messagesOf(doc), new WeakMap<MessageMap, ChatMessage>()).map((m) => m.id)).toEqual(['a', 'b']);
	});
});
