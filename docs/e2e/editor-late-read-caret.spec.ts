// THE CARET STAYS AFTER TEXT THAT ARRIVES ALL AT ONCE. Driven on the real Studio's Source editor.
//
// Several lines put in at once without the clipboard (`insertText`; dictation or a keyboard's text shortcut may do the
// same) reach the editor's DOM first, and CodeMirror reads them back. A paste never does. On iOS it waits for the next frame to read. Another change in that
// frame (the syntax worker's, a lint pass) makes it read early, and it read the text with the caret it had noted BEFORE
// the text: the caret jumped back, and the preview followed it to the wrong slide. docs/patches/README.md has the fix.
import type { Page } from '@playwright/test';
import { expect, gotoStudio, test } from './studio-fixture';

const LINES = 'Spoken first.\n\n- one\n- two';

/** Insert `text` the browser's own way, at the caret `at` or (`null`) over everything the browser selects, and run one more editor change before the next frame. Resolves
 *  with whether the editor was still waiting to read the text when that change ran. */
function insertThenChange(page: Page, text: string, at: number | null): Promise<boolean> {
	return page.evaluate(
		async ([text, at]) => {
			// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as studio-fixture.ts does).
			const view = (document.querySelector('.cm-content[aria-label="Deck source"]') as any).cmTile.root.view;
			view.focus();
			if (at === null) document.execCommand('selectAll'); // the browser's selection; the editor has not heard of it yet
			else view.dispatch({ selection: { anchor: at } });
			document.execCommand('insertText', false, text);
			await Promise.resolve(); // the editor's mutation observer runs here, and on iOS puts its read off to the next frame
			const waiting = view.observer.delayedFlush >= 0;
			view.dispatch({});
			return waiting;
		},
		[text, at] as const,
	);
}

/** The Source editor's text on both sides of its caret. */
function aroundCaret(page: Page): Promise<[string, string]> {
	return page.evaluate(() => {
		// biome-ignore lint/suspicious/noExplicitAny: as above.
		const { doc, selection } = (document.querySelector('.cm-content[aria-label="Deck source"]') as any).cmTile.root.view.state;
		return [doc.sliceString(0, selection.main.head), doc.sliceString(selection.main.head)];
	});
}

async function openSource(page: Page): Promise<string> {
	await gotoStudio(page);
	const source = page.getByRole('button', { name: 'Markdown source', exact: true }).first();
	if (await source.isVisible().catch(() => false)) await source.click();
	await page.getByLabel('Deck source').click();
	return (await aroundCaret(page)).join('');
}

for (const [name, place] of [
	['over the whole deck', () => null],
	['at the end of a line', (deck: string) => deck.indexOf('\n\n', 40)],
] as const)
	test(`@crosswidth @webkit-phone @gecko lines inserted ${name} leave the caret after them, when another change comes before they are read`, async ({ page }, info) => {
		const deck = await openSource(page);
		const at = place(deck);
		const waiting = await insertThenChange(page, LINES, at);
		// Only iOS puts the read off. Without this, the test could pass there without the case it is about.
		if (info.project.name === 'webkit-phone') expect(waiting).toBe(true);
		const after = at === null ? '' : deck.slice(at);
		await expect.poll(async () => (await aroundCaret(page))[1]).toBe(after);
		if (at !== null) expect((await aroundCaret(page))[0]).toBe(deck.slice(0, at) + LINES);
		else expect((await aroundCaret(page))[0].trim()).toBe(LINES); // WebKit keeps an empty first line here
	});
