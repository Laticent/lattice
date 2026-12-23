import type { Page } from '@playwright/test';
import { expect, LIVE_PREVIEW, test, writeDeck } from './studio-fixture';

// THE PREVIEW DRAWS FROM THE HUB (FocusedPreview.tsx THE LEAD; engineering/decisions/2026-12-22-preview-from-hub.md). A
// keystroke's render starts on the focus hub's frame lane, before the shell's transition commits the text, and the
// transitions trail the keyboard. So the preview can be handed texts out of order: the hub's newest, then an older one a
// trailing commit carries. These specs type a burst with the CPU throttled (the trailing widens), watch every frame the
// preview shows, and fail if it ever goes back to an older text, or if it does not end on the final one.

const DECK = ['# One', '', 'Alpha.', '', '---', '', '# Two', '', 'Beta.', '', '---', '', '# Three', '', 'Gamma.', ''].join('\n');

/** Put the caret right after "Beta" (slide 2). */
async function caretAfterBeta(page: Page): Promise<void> {
	await page.evaluate(() => {
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle, as editor-cursor-channel.test.tsx does.
		const view = (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
		view.focus();
		view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf('Beta') + 4 } });
	});
}

/** Start recording the text the live preview shows, once per frame. */
async function record(page: Page): Promise<void> {
	await page.evaluate((sel) => {
		const w = window as unknown as { __shown: string[] };
		w.__shown = [];
		const tick = () => {
			const doc = document.querySelector<HTMLIFrameElement>(sel)?.contentDocument;
			const text = doc?.body?.innerText ?? '';
			if (text && text !== w.__shown.at(-1)) w.__shown.push(text);
			requestAnimationFrame(tick);
		};
		tick();
	}, LIVE_PREVIEW);
}

const shown = (page: Page) => page.evaluate(() => (window as unknown as { __shown: string[] }).__shown);
/** How many of the typed letters a shown text carries after "Beta" (-1: the slide is not showing "Beta"). */
const progress = (text: string, letters: string) => {
	const m = /Beta(\w*)/.exec(text);
	if (!m) return -1;
	let n = 0;
	while (n < m[1].length && m[1][n] === letters[n]) n++;
	return n;
};

/** The Studio on DECK with the preview showing it, the caret after "Beta", recording; Chromium's CPU slowed 6x when `slow`. */
async function open(page: Page, slow: boolean): Promise<void> {
	await writeDeck(page, DECK, 3);
	await caretAfterBeta(page);
	await expect(page.frameLocator(LIVE_PREVIEW).locator('body')).toContainText('Beta.');
	await record(page);
	if (slow) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
}
/** Each step's count of typed letters is at least the one before it. */
function forwardOnly(steps: number[]): void {
	for (let i = 1; i < steps.length; i++) expect(steps[i], `frame ${i} went back: ${steps.join(',')}`).toBeGreaterThanOrEqual(steps[i - 1]);
}

for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`the preview draws from the hub ${tag}`, () => {
	test('a fast burst only ever moves the preview forward, and ends on the final text', async ({ page, browserName }) => {
		await open(page, browserName === 'chromium');
		const letters = 'abcdefghijkl';
		await page.keyboard.type(letters);
		await expect.poll(async () => progress((await shown(page)).at(-1) ?? '', letters), { timeout: 20_000 }).toBe(letters.length);
		forwardOnly((await shown(page)).map((t) => progress(t, letters)).filter((n) => n >= 0));
	});

	test('a burst that makes a new slide mid-way ends on the new slide with the final text, never back on an older one', async ({ page, browserName }) => {
		await open(page, browserName === 'chromium');
		await page.keyboard.type('ab');
		// A slide break, then a heading and words on the new slide: the break and the heading are gated keys.
		await page.keyboard.type('\n\n---\n\n# Fresh words');
		await expect(page.frameLocator(LIVE_PREVIEW).locator('body')).toContainText('Fresh words', { timeout: 20_000 });
		const texts = await shown(page);
		// Once "Fresh" has shown, the preview stays on the new slide: no frame of the old slide 2 after it.
		const first = texts.findIndex((t) => t.includes('Fresh'));
		expect(texts.slice(first).every((t) => t.includes('Fresh')), texts.slice(first).join(' | ')).toBe(true);
		// Before it, slide 2 only ever moved forward through "ab".
		forwardOnly(texts.slice(0, first).map((t) => progress(t, 'ab')).filter((n) => n >= 0));
		// And the final frame is the final text of the new slide.
		await expect.poll(async () => (await shown(page)).at(-1) ?? '').toContain('Fresh words');
	});
});

test('@gecko an IME composition reaches the preview, ending on the committed text', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'IME composition is driven through the Chrome DevTools Protocol');
	await open(page, false);
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Input.imeSetComposition', { text: 'k', selectionStart: 1, selectionEnd: 1 });
	await cdp.send('Input.imeSetComposition', { text: 'ka', selectionStart: 2, selectionEnd: 2 });
	await cdp.send('Input.insertText', { text: 'か' });
	await expect(page.frameLocator(LIVE_PREVIEW).locator('body')).toContainText('Betaか.', { timeout: 20_000 });
	await expect.poll(async () => (await shown(page)).at(-1) ?? '').toContain('Betaか.');
});
