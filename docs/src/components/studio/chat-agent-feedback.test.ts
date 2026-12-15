import { beforeAll, describe, expect, it, vi } from 'vitest';
import { OPEN_FEEDBACK_EVENT } from '@/lib/feedback-intent';
import { loadChatAgent, type MastroModel } from './mastro';

// suggest_feedback, followed from the chat agent: whatever the person wrote and whatever the model concluded, the tool
// opens nothing. It only returns the hint to type /feedback (owner, 2026-12-15: actions start with `/`).
function fakeModel() {
	let round = 0;
	const results: string[] = [];
	const complete = vi.fn(async (args: { onToolCalls?: (c: unknown[]) => void; messages?: { role: string; content: unknown }[] }) => {
		round += 1;
		if (round === 1) {
			args.onToolCalls?.([{ id: 'c1', type: 'function', function: { name: 'suggest_feedback', arguments: JSON.stringify({ summary: 'PDF export crashes' }) } }]);
			return '';
		}
		const tool = args.messages?.find((m) => m.role === 'tool');
		if (tool) results.push(String(tool.content));
		return 'Done.';
	});
	const model = {
		openRouterModel: () => 'google/gemini-3.8-flash',
		openRouterModelPrice: () => ({ promptPerM: 1, completionPerM: 1 }),
		listOpenRouterModels: async () => [{ id: 'google/gemini-3.8-flash', vision: false, video: false, aliasSlug: null }],
		complete,
	} as unknown as MastroModel;
	return { model, results };
}

describe('suggest_feedback opens nothing, on any message', () => {
	let chatAgent: Awaited<ReturnType<typeof loadChatAgent>>['chatAgent'];
	beforeAll(async () => {
		({ chatAgent } = await loadChatAgent());
	});

	for (const message of ['I want to report a bug to the Lattice team: the PDF export crashes', 'give me feedback on my opening paragraph']) {
		it(`"${message}": the popup stays shut and the model is told to point to /feedback`, async () => {
			const { model, results } = fakeModel();
			const opened = vi.fn();
			window.addEventListener(OPEN_FEEDBACK_EVENT, opened);
			try {
				await chatAgent(model, [{ role: 'user', content: message }], '# A deck', undefined, { grounding: { catalog: [], findings: [] } });
			} finally {
				window.removeEventListener(OPEN_FEEDBACK_EVENT, opened);
			}
			expect(opened).not.toHaveBeenCalled();
			expect(results.join('\n')).toMatch(/type \/feedback/);
		});
	}
});
