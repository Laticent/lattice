import type { CDPSession, Page } from '@playwright/test';
import { connectMockModel, routeMockModel, say, toolCall } from './mock-model';
import { expect, gotoStudio, openChatAtWidth, setEditorContent, test } from './studio-fixture';

/**
 * TYPING IN THE CHAT BOX COSTS THE SAME AT ANY LENGTH OF THREAD (owner, 2026-12-18: "the chat studio typing gets
 * progressively worse the more you chat"; fixed in #4287). Each keystroke used to re-render every earlier reply, and each
 * change card re-checked its rows against the deck, so the cost grew with every card in the thread.
 *
 * WHAT THIS MEASURES. The main thread's script time per keystroke (`Performance.getMetrics` ScriptDuration over 25
 * keys, CPU slowed 4x), on an empty chat and again after 30 turns that each carry a three-row change card. Each side is
 * the MEDIAN of three passes, after one warm-up pass that is thrown away: the first pass on a fresh page runs cold code
 * and read 1.2 to 2x high, which padded the ratio (the checker on #4313). The guard is the RATIO of the two, measured in
 * one run on one machine, so a slow runner moves both sides and the ratio stays put. Measured warm (#4313): healthy
 * 1.10 to 1.29x (1.12 to 1.15x with 4 cores busy); the defect (main before #4287) 9.6x and 9.7x, about 100 ms
 * against 10 ms. The ceiling, 3x, sits clear of both.
 *
 * The model is MOCKED, not spent (HARD RULE #24). The count-based twin that runs on every PR is
 * `src/components/studio/studio.chat-typing-cost.test.tsx`; this is the real-surface check, in the nightly perf job.
 *
 * A MACHINE TOKEN marks a breach, as in `studio-preview-perf.spec.ts`, so `perf-nightly.yml` can tell it from a broken
 * harness.
 */

const BREACH_TOKEN = `::perf-${'ceiling'}-breach::`;
const CEILING = 3;
const TURNS = 30;
const KEYS = 'the quick brown fox jumps';

const body = (n: number, word: string) => Array.from({ length: 6 }, (_, k) => `- ${word} point ${n}.${k + 1} for the board`).join('\n');
const DECK = ['# Board update', `## Revenue\n\n${body(2, 'Old')}`, `## Costs\n\n${body(3, 'Old')}`, `## Hiring\n\n${body(4, 'Old')}`].join('\n\n---\n\n');
// Three rows a card, as a real "tighten the deck" reply has: each row is re-checked against the deck when it renders.
const EDIT = { edits: [2, 3, 4].map((n) => ({ action: 'replace', slide: n, body: `## Slide ${n} tightened\n\n${body(n, 'New')}` })), summary: 'Tightened three slides.' };

/** Script ms per keystroke, typing KEYS with the CPU slowed 4x. Each key waits for the frame it caused. */
async function scriptPerKey(page: Page, cdp: CDPSession): Promise<number> {
	const box = page.getByRole('textbox', { name: 'Message Mastro' });
	await box.click();
	const script = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration')?.value ?? 0;
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
	const before = await script();
	for (const ch of KEYS) {
		await page.keyboard.type(ch);
		// Two frames: the one the key scheduled, then the next, so its paint is in the count.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	}
	const after = await script();
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
	await expect(box).toHaveValue(KEYS);
	await box.fill('');
	return ((after - before) * 1000) / KEYS.length;
}

test('a keystroke costs the same after 30 turns with change cards as on an empty chat @perf', async ({ page }) => {
	test.setTimeout(300_000);
	await connectMockModel(page);
	// Each ask: the model proposes an edit (a change card), then answers once the tool result is back.
	await routeMockModel(page, (messages) => (messages.at(-1)?.role === 'tool' ? say('Slide 2 leads with the number now.') : toolCall('edit_slides', EDIT)));
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await openChatAtWidth(page, 1440);
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Performance.enable');

	/** The median of three passes: one slow pass (a garbage collection, a timer) does not move it. */
	const median = async () => {
		const xs = [await scriptPerKey(page, cdp), await scriptPerKey(page, cdp), await scriptPerKey(page, cdp)].sort((a, b) => a - b);
		return xs[1];
	};
	await scriptPerKey(page, cdp); // warm-up: the first pass runs cold code
	const empty = await median();
	const box = page.getByRole('textbox', { name: 'Message Mastro' });
	for (let turn = 0; turn < TURNS; turn++) {
		await box.fill(`Message ${turn}: tighten slide two`);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(`Message ${turn}: tighten slide two`, { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0, { timeout: 30_000 });
	}
	// The thread really carries the cards this is about: one card per turn, every one on screen (the thread on screen is
	// not capped; `CHAT_CAP` caps only what is saved). A lighter thread would make the long side cheap and the guard green.
	await expect(page.getByRole('button', { name: 'Apply all', exact: true })).toHaveCount(TURNS);
	const long = await median();
	const ratio = long / empty;
	console.log(`chat typing: ${empty.toFixed(1)} ms/key empty, ${long.toFixed(1)} ms/key after ${TURNS} card turns, ${ratio.toFixed(2)}x`);
	expect(ratio, `${BREACH_TOKEN} chat typing: a keystroke after ${TURNS} card turns costs ${ratio.toFixed(2)}x an empty chat's (${long.toFixed(1)} vs ${empty.toFixed(1)} ms of script), past the ${CEILING}x ceiling — earlier replies re-render on every key again`).toBeLessThan(CEILING);
});
