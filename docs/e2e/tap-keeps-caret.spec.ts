import type { Page } from '@playwright/test';
import { deckEditorText, expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// A TAP KEEPS ITS CARET on a busy phone (#4744, docs/src/components/studio/editor-tap-caret.ts). CodeMirror hears of a tap's
// caret from `selectionchange`, and refreshes its view 10 ms after the focus. On a loaded machine the event came after the
// refresh in 32 of 600 taps, and the text typed next went in at the start of the deck. Load is no signal to test on, so the
// event is delivered late instead: with that alone, the editor without the fix missed 20 of 20 taps.

const DECK = '# A deck\n\n- one line here\n- two line here';

interface LateWindow {
	__lateSelection?: boolean;
	__refreshed?: number;
}

/** The deck editor's CodeMirror view, through the handle its content node carries (as studio-fixture.ts reaches it). */
const VIEW = `(() => { const e = document.querySelector('[aria-label="Deck source"]'); return e.cmTile?.root?.view ?? e.cmView?.rootView?.view; })()`;

/** Hold every `selectionchange` from the page until `release`, as a phone too busy to deliver it does. */
async function holdSelectionEvents(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as LateWindow;
		w.__lateSelection = true;
		window.addEventListener('selectionchange', (e) => w.__lateSelection && e.stopImmediatePropagation(), true);
	});
}
async function releaseSelectionEvents(page: Page): Promise<void> {
	await page.evaluate(() => {
		(window as unknown as LateWindow).__lateSelection = false;
		document.dispatchEvent(new Event('selectionchange'));
	});
}

test('text typed after a tap goes where the tap was, even when the page hears of the caret late @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
	await setEditorContent(page, DECK);
	await expect.poll(() => deckEditorText(page)).toBe(DECK);

	// The editor without the focus, its caret at the start of the deck, and the point just after the last letter.
	const end = await page.evaluate<{ x: number; y: number }>(`(() => {
		const v = ${VIEW};
		v.contentDOM.blur();
		getSelection().removeAllRanges();
		v.dispatch({ selection: { anchor: 0 } });
		const r = v.coordsAtPos(v.state.doc.length);
		return { x: r.left + 2, y: (r.top + r.bottom) / 2 };
	})()`);
	await holdSelectionEvents(page);
	// The refresh is the signal to type on: the first update of the view after it has the focus.
	await page.evaluate(`(() => {
		const v = ${VIEW};
		const update = v.update;
		v.update = function (...args) { const r = update.apply(this, args); if (v.hasFocus) window.__refreshed = (window.__refreshed ?? 0) + 1; return r; };
	})()`);
	await page.touchscreen.tap(end.x, end.y);
	await expect.poll(() => page.evaluate(() => (window as unknown as LateWindow).__refreshed ?? 0)).toBeGreaterThan(0);

	await page.keyboard.type('!');
	await expect.poll(() => deckEditorText(page)).toContain('!');
	expect(await deckEditorText(page)).toBe(`${DECK}!`);

	// The late event, once it comes, moves nothing.
	await releaseSelectionEvents(page);
	await page.keyboard.type('?');
	await expect.poll(() => deckEditorText(page)).toBe(`${DECK}!?`);
});
