import { beforeAll, describe, expect, it, vi } from 'vitest';
import { OPEN_FEEDBACK_EVENT, openFeedback } from '@/lib/feedback-intent';
import { toldNote } from './change-card';
import { loadChatAgent, type MastroModel } from './mastro';

// open_feedback's guard, followed from the chat agent: it must read what the person TYPED. The turn the model sees is
// decorated (MastroChat appends the toldNote, and compaction prefixes a summary), and both name the deck, which the
// guard reads as "this is about their deck" (blast-radius check on #4243).
function fakeModel() {
	let round = 0;
	const complete = vi.fn(async (args: { onToolCalls?: (c: unknown[]) => void }) => {
		round += 1;
		if (round === 1) {
			args.onToolCalls?.([{ id: 'c1', type: 'function', function: { name: 'open_feedback', arguments: JSON.stringify({ summary: 'PDF export crashes' }) } }]);
			return '';
		}
		return 'Done.';
	});
	const model = {
		openRouterModel: () => 'google/gemini-3.8-flash',
		openRouterModelPrice: () => ({ promptPerM: 1, completionPerM: 1 }),
		listOpenRouterModels: async () => [{ id: 'google/gemini-3.8-flash', vision: false, video: false, aliasSlug: null }],
		complete,
	} as unknown as MastroModel;
	return { model, complete };
}

describe('open_feedback reads the person’s own words, not the decorated turn', () => {
	let chatAgent: Awaited<ReturnType<typeof loadChatAgent>>['chatAgent'];
	beforeAll(async () => {
		({ chatAgent } = await loadChatAgent());
	});

	const typed = 'I want to report a bug: the PDF export in Lattice crashes every time';
	const decorated = `${typed}${toldNote(['You applied 2 edits to slide 3.'], 12)}`;

	it('the decorated turn alone would veto it: the note names the deck', () => {
		expect(decorated).toMatch(/deck|slide/i);
	});

	for (const [name, userText, opens] of [
		['opens on the raw words, with the toldNote attached to the turn', typed, true],
		['stays shut when the raw words are not given (a host that forgets fails safe)', undefined, false],
	] as const) {
		it(name, async () => {
			const { model } = fakeModel();
			const opened = vi.fn();
			window.addEventListener(OPEN_FEEDBACK_EVENT, opened);
			try {
				await chatAgent(model, [{ role: 'user', content: decorated }], '# A deck', undefined, { grounding: { catalog: [], findings: [] }, openFeedback, ...(userText ? { userText } : {}) });
			} finally {
				window.removeEventListener(OPEN_FEEDBACK_EVENT, opened);
			}
			expect(opened).toHaveBeenCalledTimes(opens ? 1 : 0);
		});
	}
});
