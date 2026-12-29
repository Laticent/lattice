import { deckEditorText, expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// A TAP KEEPS ITS CARET on a busy phone (#4744, docs/src/components/studio/editor-tap-caret.ts). CodeMirror hears of a tap's
// caret from `selectionchange`, and refreshes its view 10 ms after the focus, writing its own caret back. On a loaded
// machine the refresh came first in 32 of 600 taps, and the text typed next went in at the start of the deck. Load is no
// signal to test on, so the test runs that refresh itself, as soon as the tap's click has been heard: `update([])` is what
// CodeMirror's timer calls.

const DECK = '# A deck\n\n- one line here\n- two line here';

/** The deck editor's CodeMirror view, through the handle its content node carries (as studio-fixture.ts reaches it). */
const VIEW = `(() => { const e = document.querySelector('[aria-label="Deck source"]'); return e.cmTile?.root?.view ?? e.cmView?.rootView?.view; })()`;

test('text typed after a tap goes where the tap was, even when the editor refreshes before it hears of the caret @webkit-phone', async ({ page }) => {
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
	await page.evaluate(`addEventListener('click', () => { ${VIEW}.update([]); window.__refreshed = true; }, { once: true })`);
	await page.touchscreen.tap(end.x, end.y);
	await expect.poll(() => page.evaluate('window.__refreshed')).toBe(true);

	await page.keyboard.type('!?');
	await expect.poll(() => deckEditorText(page)).toContain('!?');
	expect(await deckEditorText(page)).toBe(`${DECK}!?`);
});
