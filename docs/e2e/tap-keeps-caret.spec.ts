import { devices, type Page } from '@playwright/test';
import { deckEditorText, expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// A TAP KEEPS ITS CARET on a busy phone (#4744, docs/src/lib/editor-tap-caret.ts). CodeMirror hears of a tap's
// caret from `selectionchange`, and refreshes its view 10 ms after the focus, writing its own caret back. On a loaded
// machine the refresh came first in 32 of 600 taps, and the text typed next went in at the start of the deck. Load is no
// signal to test on, so the test runs that refresh itself, as soon as the tap's click has been heard: `update([])` is what
// CodeMirror's timer calls.

const DECK = '# A deck\n\n- one line here\n- two line here';

/** The deck editor's CodeMirror view, through the handle its content node carries (as studio-fixture.ts reaches it). */
const VIEW = `(() => { const e = document.querySelector('[aria-label="Deck source"]'); return e.cmTile?.root?.view ?? e.cmView?.rootView?.view; })()`;

/** Without the focus and its caret at the start, the editor is tapped just after its last letter, and refreshes before it hears of the caret. */
async function typesWhereTapped(page: Page, view: string, text: () => Promise<string | null>) {
	const end = await page.evaluate<{ x: number; y: number }>(`(() => {
		const v = ${view};
		v.contentDOM.blur();
		getSelection().removeAllRanges();
		v.dispatch({ selection: { anchor: 0 } });
		const r = v.coordsAtPos(v.state.doc.length);
		return { x: r.left + 2, y: (r.top + r.bottom) / 2 };
	})()`);
	await page.evaluate(`addEventListener('click', () => { ${view}.update([]); window.__refreshed = true; }, { once: true })`);
	await page.touchscreen.tap(end.x, end.y);
	await expect.poll(() => page.evaluate('window.__refreshed')).toBe(true);
	await page.keyboard.type('!?');
	await expect.poll(text).toContain('!?');
	expect(await text()).toBe(`${DECK}!?`);
}

test('text typed after a tap goes where the tap was, even when the editor refreshes before it hears of the caret @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
	await setEditorContent(page, DECK);
	await expect.poll(() => deckEditorText(page)).toBe(DECK);
	await typesWhereTapped(page, VIEW, () => deckEditorText(page));
});

// The Playground's editor had no such guard: on an iPhone the caret of the first tap went back to the top of the deck 30 ms later.
test('in the Playground too, text typed after a tap goes where the tap was @webkit-phone', async ({ page }) => {
	const view = VIEW.replace('[aria-label="Deck source"]', '.cm-content');
	await page.addInitScript((deck) => {
		localStorage.setItem('feybon-docs-pg-source', deck);
		localStorage.setItem('feybon-docs-pg-inserted-hash', 'zz');
	}, DECK);
	await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
	const text = () => page.evaluate<string>(`${view}.state.doc.toString()`);
	await expect.poll(text).toBe(DECK);
	await typesWhereTapped(page, view, text);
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

// ANDROID (#4812): for a second after some touches CodeMirror leaves the page's caret alone, and letters typed in it went to the start
// of the line (`bBody one.acdef`). `redrawEndsPause` in editor-tap-caret.ts. `open` makes that second a minute, so that a slow
// machine still types inside it.
test.describe('on Android', () => {
	const { userAgent, viewport, isMobile, hasTouch, deviceScaleFactor } = devices['Pixel 7'];
	test.use({ userAgent, viewport, isMobile, hasTouch, deviceScaleFactor });
	const LINE = 'Body one two.';
	const open = async (page: Page) => {
		await gotoStudio(page);
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(page.getByLabel('Deck source')).toBeVisible();
		await setEditorContent(page, `# A deck\n\n${LINE}\n\nMore.`);
		await expect.poll(() => deckEditorText(page)).toContain(LINE);
		await page.evaluate(() => {
			const later = window.setTimeout.bind(window);
			window.setTimeout = ((f: TimerHandler, ms?: number, ...a: unknown[]) => later(f, ms === 1000 ? 60_000 : ms, ...a)) as typeof window.setTimeout;
		});
	};
	/** Select `from` to `to` in the line, in the editor and so in the page. */
	const select = (page: Page, from: number, to = from) =>
		page.evaluate<{ x: number; y: number }>(`(() => {
			const v = ${VIEW}, at = v.state.doc.toString().indexOf('${LINE}');
			v.focus();
			v.dispatch({ selection: { anchor: at + ${from}, head: at + ${to} } });
			const r = v.coordsAtPos(at + ${to});
			return { x: r.left, y: (r.top + r.bottom) / 2 };
		})()`);

	for (const [where, at] of [['start', 0], ['middle', 5], ['end', LINE.length]] as const) {
		test(`letters typed after a tap on the caret, at the ${where} of a line, stay in order`, async ({ page }) => {
			await open(page);
			// The caret is there, and the editor is without the focus: the tap that gives it the focus moves nothing.
			const spot = await select(page, at);
			await page.evaluate(`(() => { ${VIEW}.contentDOM.blur(); getSelection().removeAllRanges(); })()`);
			await page.evaluate(`addEventListener('click', () => { window.__tapped = true; }, { once: true })`);
			await page.touchscreen.tap(spot.x + (at ? 0 : 1), spot.y);
			await expect.poll(() => page.evaluate('window.__tapped')).toBe(true);
			await page.keyboard.type('abcdef');
			await expect.poll(async () => (await deckEditorText(page))?.length).toBe(`# A deck\n\n${LINE}\n\nMore.`.length + 6);
			expect(await deckEditorText(page)).toContain(`\n${LINE.slice(0, at)}abcdef${LINE.slice(at)}\n`);
		});
	}

	test('a word an Android keyboard composes after a tapped suggestion follows it', async ({ page }) => {
		await open(page);
		const spot = await select(page, LINE.length);
		await page.evaluate(`(() => { ${VIEW}.contentDOM.blur(); getSelection().removeAllRanges(); addEventListener('click', () => { window.__tapped = true; }, { once: true }); })()`);
		await page.touchscreen.tap(spot.x, spot.y);
		await expect.poll(() => page.evaluate('window.__tapped')).toBe(true);
		// The suggestion arrives whole; the next word grows in place until the keyboard is done with it.
		const keyboard = await page.context().newCDPSession(page);
		await keyboard.send('Input.insertText', { text: ' hello ' });
		// The page tells of a moved caret after it has drawn, and it was that news that sent the next word astray.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r)))));
		for (const text of ['a', 'ab', 'abc']) await keyboard.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
		await keyboard.send('Input.insertText', { text: 'abc' });
		await expect.poll(async () => (await deckEditorText(page))?.length).toBe(`# A deck\n\n${LINE}\n\nMore.`.length + 10);
		expect(await deckEditorText(page)).toContain(`\n${LINE} hello abc\n`);
	});

	test('letters typed over a selection whose handle was just dragged replace it, in order', async ({ page }) => {
		await open(page);
		await select(page, 5);
		// What a dragged handle does to the page: one end of the selection stays, the other moves.
		await page.evaluate(`(() => { const v = ${VIEW}, at = v.state.doc.toString().indexOf('${LINE}'), a = v.domAtPos(at + 5), b = v.domAtPos(at + 8); getSelection().setBaseAndExtent(a.node, a.offset, b.node, b.offset); })()`);
		await expect.poll(() => page.evaluate(`(() => { const s = ${VIEW}.state.selection.main; return s.to - s.from; })()`)).toBe(3);
		expect(await page.evaluate(`${VIEW}.inputState.androidSelection`), 'CodeMirror holds its caret back').toBeGreaterThan(-1);
		await page.keyboard.type('abcdef');
		await expect.poll(() => deckEditorText(page)).toContain('f two.');
		expect(await deckEditorText(page)).toContain('\nBody abcdef two.\n');
	});
});
