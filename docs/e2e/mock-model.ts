// A MOCKED chat model for e2e specs (HARD RULE #24: no real key, no spend): the OpenRouter catalog entry, the
// streamed (SSE) replies, and the frames for a tool call or a plain answer. New chat specs import these; older ones
// still carry their own copies.

import type { BrowserContext, Page } from '@playwright/test';

export const MODELS = [{ id: 'test/model', name: 'Test Model', context_length: 100000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 } }];
export const USAGE = { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20, cost: 0.01 };
export const sse = (frames: unknown[]) => `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`;
export type Msg = { role: string; content: unknown };
/** A message's text, whether the content is a string or an array of parts. */
export const text = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (p && typeof p === 'object' && 'text' in p ? String((p as { text: unknown }).text) : '')).join('') : '');
/** The frames of one tool call. */
export const toolCall = (name: string, args: unknown) => [
	{ id: 'g', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `call-${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] },
	{ id: 'g', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: USAGE },
];
/** The frames of a plain answer. */
export const say = (t: string) => [
	{ id: 'g', choices: [{ index: 0, delta: { content: t } }] },
	{ id: 'g', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: USAGE },
];

/** Connect the Studio to the mocked model before the page loads: a throwaway key, the test model, no dedup. */
export async function connectMockModel(page: Page | BrowserContext) {
	await page.addInitScript(() => {
		try {
			localStorage.setItem('lattice-db-or-key', 'sk-e2e-mock-not-a-real-key');
			localStorage.setItem('lattice-db-or-model', 'test/model');
			localStorage.setItem('lattice-db-dedup', 'off');
		} catch {
			/* storage unavailable: the spec fails loudly on the missing control */
		}
	});
}

/**
 * Answer the Studio's model calls: the catalog from MODELS, and each chat request with `reply(messages, n)`'s frames
 * (n counts from 1). Returns every request's messages, in order.
 */
export async function routeMockModel(page: Page | BrowserContext, reply: (messages: Msg[], n: number) => unknown[]): Promise<Msg[][]> {
	const requests: Msg[][] = [];
	await page.route('https://openrouter.ai/**', async (route) => {
		const url = route.request().url();
		if (!url.includes('/chat/completions')) {
			await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(url.includes('/models') ? { data: MODELS } : { data: [] }) });
			return;
		}
		const messages = (JSON.parse(route.request().postData() || '{}') as { messages: Msg[] }).messages;
		requests.push(messages);
		await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(reply(messages, requests.length)) });
	});
	return requests;
}
