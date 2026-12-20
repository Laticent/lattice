import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetChatStoreForTests, hydrateChat } from './chat-store';
import { CHAT_TRACE_KEEP, type ChatMessage, loadChat, saveChat } from './studio-store';

// Show-work traces ride the saved chat, so a full storage must cost traces, never a reply. This file runs without
// IndexedDB, so the store is localStorage (chat-store.ts, CHAT_DOC_PREFIX); a "fresh page" is a store reset.
const trace = { sent: { primer: 1, deck: 1, history: 1, tools: 1, docs: 0, photos: 0 }, rounds: [{ calls: [], cost: 0, prompt: 1, completion: 1, text: 'x'.repeat(8000) }] };
const thread = (n: number): ChatMessage[] => Array.from({ length: n }, (_, i) => (i % 2 === 0 ? { role: 'user' as const, content: `q${i}` } : { role: 'assistant' as const, content: `a${i}`, trace }));
/** What a fresh page reads back from storage. */
async function reloaded(deckId: string): Promise<ChatMessage[]> {
	__resetChatStoreForTests();
	await hydrateChat(deckId);
	return loadChat(deckId);
}
// A run of the trace's x's, as base64 (what the stored key holds).
const TRACE_B64 = btoa('xxxxxx');

beforeEach(() => {
	localStorage.clear();
	__resetChatStoreForTests();
});
afterEach(() => vi.restoreAllMocks());

describe('chat traces and storage', () => {
	it('keeps traces only on the newest replies', async () => {
		await saveChat('d', thread(60));
		const out = loadChat('d');
		expect(out.filter((m) => m.trace).length).toBe(CHAT_TRACE_KEEP);
		expect(out[59].trace).toBeTruthy(); // the newest reply keeps its trace
		expect(out[1].trace).toBeUndefined(); // the oldest does not
		expect(out.map((m) => m.content)).toEqual(thread(60).map((m) => m.content)); // no words were lost
	});

	it('when storage refuses the write, drops traces before it drops the reply, from the stored copy only', async () => {
		const real = Storage.prototype.setItem;
		// A quota that fits the thread's words and a few traces, not twenty.
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
			if (v.length > 60_000) throw new DOMException('full', 'QuotaExceededError');
			return real.call(this, k, v);
		});
		expect(await saveChat('d', thread(60))).toBe(true);
		// This tab keeps every trace it has: one refusal must not delete them from the thread for good.
		expect(loadChat('d').filter((m) => m.trace).length).toBe(CHAT_TRACE_KEEP);
		const back = await reloaded('d');
		expect(back.length).toBe(60);
		expect(back[59].content).toBe('a59');
		expect(back.filter((m) => m.trace).length).toBeLessThanOrEqual(3);
	});

	it('still saves the words when not even three traces fit', async () => {
		const real = Storage.prototype.setItem;
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
			if (v.includes(TRACE_B64)) throw new DOMException('full', 'QuotaExceededError');
			return real.call(this, k, v);
		});
		expect(await saveChat('d', thread(10))).toBe(true);
		const back = await reloaded('d');
		expect(back.length).toBe(10);
		expect(back.some((m) => m.trace)).toBe(false);
	});
});

describe('a compaction briefing outlives the message cap', () => {
	it('carries the briefing onto the new first message when the cap trims the one that held it', async () => {
		const t = thread(70);
		t[2] = { ...t[2], compacted: { summary: 'earlier context', count: 12, saved: 900 } };
		await saveChat('d', t);
		const back = loadChat('d');
		expect(back.length).toBe(60);
		expect(back[0].compacted?.summary).toBe('earlier context');
		expect(back[0].content).toBe(t[10].content);
	});

	it('leaves a thread alone when its briefing is still inside the cap', async () => {
		const t = thread(20);
		t[0] = { ...t[0], compacted: { summary: 'kept', count: 4, saved: 1 } };
		await saveChat('d', t);
		expect(loadChat('d').filter((m) => m.compacted).length).toBe(1);
	});
});
