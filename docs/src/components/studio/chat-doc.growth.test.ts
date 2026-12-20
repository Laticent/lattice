// How big a deck's chat document grows over many sessions (engineering/decisions/2026-11-12-chat-threads-crdt.md
// §11.4; the inversion lens's "the document grows with every page load"). Every page load is a new Yjs client, and the
// state keeps a little for each, plus the record of deleted ids (chat-doc.ts `goneOf`, bounded by CHAT_GONE_KEEP).
// 1,000 sessions, each adding a turn, flagging the reply and running into the cap: the state must stay under a ceiling,
// so a change that makes it grow without bound fails here. Measured and printed; the ceiling has headroom over the
// measurement, not over a guess.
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
	it('stays bounded: 1,000 sessions keep the newest 60 messages, at most CHAT_GONE_KEEP deleted ids, under 192 KB', () => {
		const r = grow(1000);
		console.log(`1,000 sessions: ${r.bytes} B of state for ${r.live} messages (${r.json} characters as JSON), ${r.gone} deleted ids remembered`);
		expect(r.live).toBe(CHAT_CAP);
		expect(r.gone).toBeLessThanOrEqual(CHAT_GONE_KEEP);
		expect(r.bytes).toBeLessThan(192 * 1024);
	}, 120_000);
});
