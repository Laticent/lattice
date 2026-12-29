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

// The two ways an earlier version of the fix was worse than no fix: it handed CodeMirror a caret instead of letting
// CodeMirror read it.

test('a tap at the end of a wrapped row leaves the caret on that row @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await setEditorContent(page, `- ${'the quick brown fox jumps over the lazy dog '.repeat(4)}`);
	// The first position of the second row, and a point to the right of the first row's last letter.
	const wrap = await page.evaluate<{ pos: number; x: number; y: number }>(`(() => {
		const v = ${VIEW};
		v.contentDOM.blur();
		getSelection().removeAllRanges();
		v.dispatch({ selection: { anchor: 0 } });
		const row = v.coordsAtPos(1);
		let pos = 1;
		while (v.coordsAtPos(pos, 1).top < row.bottom - 2) pos++;
		return { pos, x: v.coordsAtPos(pos, -1).right + 6, y: (row.top + row.bottom) / 2 };
	})()`);
	await page.touchscreen.tap(wrap.x, wrap.y);
	// `assoc` -1 is CodeMirror's name for the row before the wrap.
	await expect.poll(() => page.evaluate(`(() => { const s = ${VIEW}.state.selection.main; return [s.head, s.assoc]; })()`)).toEqual([wrap.pos, -1]);
});

test('a tap keeps text the editor has not read from the page yet @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await setEditorContent(page, DECK);
	const end = await page.evaluate<{ x: number; y: number }>(`(() => {
		const v = ${VIEW};
		v.focus();
		v.dispatch({ selection: { anchor: 3 } });
		const r = v.coordsAtPos(v.state.doc.length);
		return { x: r.left + 2, y: (r.top + r.bottom) / 2 };
	})()`);
	// On iOS CodeMirror reads a new line that the browser put in the page on the next frame. Frames are held back until the
	// tap is over, as a busy phone does.
	await page.evaluate(`(() => {
		const raf = requestAnimationFrame.bind(window);
		const held = [];
		window.requestAnimationFrame = (f) => held.push(f);
		addEventListener('click', () => setTimeout(() => { window.requestAnimationFrame = raf; for (const f of held) raf(f); window.__released = held.length; }, 50), { once: true });
		const line = document.createElement('div');
		line.textContent = 'NEW';
		const content = ${VIEW}.contentDOM;
		content.insertBefore(line, content.children[1]);
	})()`);
	await page.touchscreen.tap(end.x, end.y);
	await expect.poll(() => page.evaluate('window.__released')).toBeGreaterThan(0);
	await expect.poll(() => deckEditorText(page)).toContain('NEW');
});
