// TYPING IN THE CHAT BOX COSTS THE SAME AT ANY LENGTH OF THREAD (owner, 2026-12-18: "the chat studio typing gets
// progressively worse the more you chat"). Every keystroke re-renders the panel; it used to re-render every past turn
// with it, and each change card re-judged its rows against the deck, so a keystroke cost grew with the thread. Past
// turns are memoized now (`TranscriptTurn` in MastroChat.tsx). This pins it by COUNT, not by time: a keystroke renders no
// change card and re-judges no row, however long the thread.
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetChatStoreForTests, writeChat } from './chat-store';
import type { ChatMessage, ChatProposal } from './studio-store';

const counts = vi.hoisted(() => ({ cards: 0, reconcile: 0 }));

vi.mock('./ChangeCard', async (orig) => {
	const real = await orig<typeof import('./ChangeCard')>();
	return {
		...real,
		ChangeCard: (p: Parameters<typeof real.ChangeCard>[0]) => {
			counts.cards++;
			return real.ChangeCard(p);
		},
	};
});
vi.mock('./change-card', async (orig) => {
	const real = await orig<typeof import('./change-card')>();
	return {
		...real,
		reconcile: (...a: Parameters<typeof real.reconcile>) => {
			counts.reconcile++;
			return real.reconcile(...a);
		},
	};
});
vi.mock('./mastro', async (orig) => ({
	...(await orig<typeof import('./mastro')>()),
	useMastroStatus: () => ({ ready: true, generation: 'openrouter', modelName: 'test', remaining: null, price: { promptPerM: 1, completionPerM: 2 } }),
	agentTurnUsd: () => null,
}));

const { MastroChat, __clearPendingNotices } = await import('./MastroChat');

const DECK = '# Board update\n\n---\n\n## Revenue\n\n- Old point one\n- Old point two\n';
const proposal = (): ChatProposal => ({
	label: 'Slide 2',
	slide: 2,
	action: 'replace',
	raw: { action: 'replace', slide: 2, body: '## Revenue grew\n\n- New point one' },
	before: '## Revenue\n\n- Old point one\n- Old point two',
	after: '## Revenue grew\n\n- New point one',
	diff: [{ type: 'del', text: '## Revenue' }, { type: 'add', text: '## Revenue grew' }],
});
/** `n` turns, each a question and a reply that carries a change card. */
const thread = (n: number): ChatMessage[] => Array.from({ length: n }, (_, k): ChatMessage[] => [{ role: 'user', content: `Question ${k}` }, { role: 'assistant', content: `Answer ${k}`, proposed: [proposal()] }]).flat();

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory();
	localStorage.clear();
	__clearPendingNotices();
	__resetChatStoreForTests({ backend: 'idb' });
	counts.cards = 0;
	counts.reconcile = 0;
});
afterEach(() => {
	cleanup();
	__resetChatStoreForTests();
});

describe('typing in the chat box', () => {
	// 30 turns is 60 messages, the most a thread holds (chat-doc.ts CHAT_CAP): the longest thread a keystroke can meet.
	for (const turns of [1, 30]) {
		it(`renders no change card and re-judges no row per keystroke (${turns} card turns)`, async () => {
			await writeChat('deck-1', thread(turns));
			__resetChatStoreForTests({ backend: 'idb' });
			let commits = 0;
			render(
				<React.Profiler id="chat" onRender={() => commits++}>
					<MastroChat deckId="deck-1" source={DECK} aiReady onApply={() => {}} onConnect={() => {}} />
				</React.Profiler>,
			);
			expect(await screen.findByText(`Answer ${turns - 1}`)).toBeTruthy();
			expect(counts.cards).toBeGreaterThanOrEqual(turns); // the cards are on screen: the count below means something
			const box = screen.getByRole('textbox', { name: 'Message Mastro' });
			counts.cards = 0;
			counts.reconcile = 0;
			commits = 0;
			let typed = '';
			for (const ch of 'tighten slide two') {
				typed += ch;
				fireEvent.change(box, { target: { value: typed } });
			}
			expect((box as HTMLTextAreaElement).value).toBe('tighten slide two');
			expect(counts.cards).toBe(0);
			expect(counts.reconcile).toBe(0);
			// One render of the panel per keystroke. The / menu reset its state in an effect on the text, which
			// rendered the panel a second time on every keystroke (SlashMenu.tsx).
			expect(commits).toBe('tighten slide two'.length);
		});
	}

	it('an edit to the deck re-judges the cards, so a card still follows the deck', async () => {
		await writeChat('deck-1', thread(3));
		__resetChatStoreForTests({ backend: 'idb' });
		const { rerender } = render(<MastroChat deckId="deck-1" source={DECK} aiReady onApply={() => {}} onConnect={() => {}} />);
		expect(await screen.findByText('Answer 2')).toBeTruthy();
		counts.reconcile = 0;
		rerender(<MastroChat deckId="deck-1" source={`${DECK}\n- A third point\n`} aiReady onApply={() => {}} onConnect={() => {}} />);
		expect(counts.reconcile).toBe(3);
	});
});
