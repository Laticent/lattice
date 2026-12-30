// SELECT ALL, THEN TYPE, LEAVES EXACTLY WHAT WAS TYPED. Driven on the real Studio's Source editor.
//
// @codemirror/view 6.44 rewrote the reader that turns the browser's own edit back into a document change. When the
// browser replaces a selection that runs to the end of the deck, it leaves one line holding the typed text and removes
// the rest, and that line's tile still remembers the lines that used to follow it (`breakAfter`). 6.43 never put a
// break after the last line it read; 6.44.2 does, so Chromium and WebKit turned "select all, type x" into "x\n"
// (Firefox edits the DOM differently there, but gains the same stray line on a selection that starts mid-line: the
// third test). A docs/patches fix (`feybonLastLine`) restored the 6.43 rule for the end of the document only; 6.44.3
// fixed it upstream and that fix retired (docs/patches/README.md).
//
// The second test holds the other side of that rule: a selection that stops before the last line keeps the break
// before the line that follows it.
import type { Page } from '@playwright/test';
import { expect, gotoStudio, selectAllInEditor, setEditorContent, slideCount, test } from './studio-fixture';

/** The Source editor's document and main selection, read from CodeMirror's own state. */
function editorState(page: Page): Promise<{ doc: string; from: number; to: number } | null> {
	return page.evaluate(() => {
		const el = document.querySelector('.cm-content[aria-label="Deck source"]');
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as studio-fixture.ts does).
		const handle = el as any;
		const view = handle?.cmTile?.root?.view ?? handle?.cmView?.rootView?.view ?? null;
		if (!view) return null;
		const { from, to } = view.state.selection.main;
		return { doc: view.state.doc.toString(), from, to };
	});
}

/** Open the Studio on its welcome deck, in Source, with the caret in the editor. Returns the deck as it loaded. */
async function openSource(page: Page): Promise<string> {
	await gotoStudio(page);
	const sourceTab = page.getByRole('button', { name: 'Markdown source', exact: true }).first();
	if (await sourceTab.isVisible().catch(() => false)) await sourceTab.click();
	await page.getByLabel('Deck source').click();
	const before = await editorState(page);
	if (!before) throw new Error('no CodeMirror view behind `Deck source`');
	// The case needs a deck of several lines: one line has no break to get wrong.
	expect(before.doc.split('\n').length).toBeGreaterThan(3);
	return before.doc;
}

test('@crosswidth @webkit-phone @gecko select all, then a letter, leaves just the letter', async ({ page }) => {
	const deck = await openSource(page);
	// Select all as the fixture does: on `webkit-phone` CodeMirror runs in its Mac mode (the iPhone user agent), where
	// Ctrl+A is the Emacs-style "line start" and Cmd+A selects all, as on a real iPhone's keyboard. A bare Ctrl+A left
	// the click's caret at its line's start (86..86 on the welcome deck: nightly 51324673366, and every run in the
	// sandbox). Why CI usually passed is not known: with the caret at a line's start the command does nothing, and a
	// native select-all may then run, but the sandbox's WebKit runs none. `selectAllInEditor` presses, reads
	// CodeMirror's state, and takes Cmd+A when the first press did not select the whole deck.
	await selectAllInEditor(page);
	await expect.poll(async () => editorState(page).then((s) => s && `${s.from}..${s.to}`)).toBe(`0..${deck.length}`);
	await page.keyboard.type('x');
	await expect.poll(async () => (await editorState(page))?.doc).toBe('x');
});

test('@crosswidth @webkit-phone @gecko a selection that stops short of the end keeps the line after it', async ({ page }) => {
	const deck = await openSource(page);
	await page.keyboard.press('ControlOrMeta+Home');
	await expect.poll(async () => editorState(page).then((s) => s && `${s.from}..${s.to}`)).toBe('0..0');
	// Three lines down from the start: the selection ends at the start of line 4, so the break before it is selected.
	for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
	const lineFour = deck.split('\n').slice(0, 3).join('\n').length + 1;
	await expect.poll(async () => editorState(page).then((s) => s && `${s.from}..${s.to}`)).toBe(`0..${lineFour}`);
	await page.keyboard.type('x');
	await expect.poll(async () => (await editorState(page))?.doc).toBe(`x${deck.slice(lineFour)}`);
});

// Not only select-all: any selection that runs to the END of the deck takes the same path. Firefox fails this one
// unpatched (the kept text, the letter, then a stray "\n") although it gets select-all right, so this is the gecko
// arm's failing case.
test('@crosswidth @webkit-phone @gecko a selection from mid-line to the end, then a letter, ends at the letter', async ({ page }) => {
	await openSource(page);
	// A SHORT deck, every line drawn. On the iPhone path Shift+End is the browser's own selection extend, which stops at
	// the last line CodeMirror has drawn; on a loaded machine it had drawn only part of the 1,745-character welcome deck
	// and the selection ended at 613 (5 of 5 at 4 workers). Three short lines hit the same reader path (the review's
	// harness reproduced it on "ab\ncd\nef").
	const deck = '# One\n\nTwo three\n\nFour five';
	await setEditorContent(page, deck);
	await page.keyboard.press('ControlOrMeta+Home');
	for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
	await expect.poll(async () => editorState(page).then((s) => s && `${s.from}..${s.to}`)).toBe('3..3');
	await page.keyboard.press('Shift+ControlOrMeta+End');
	await expect.poll(async () => editorState(page).then((s) => s && `${s.from}..${s.to}`)).toBe(`3..${deck.length}`);
	await page.keyboard.type('x');
	await expect.poll(async () => (await editorState(page))?.doc).toBe(`${deck.slice(0, 3)}x`);
});

// WHOLE LINES, TYPED OVER, KEEP THE BREAK BEFORE THE NEXT LINE. Firefox replaces them with text that sits loose in front
// of the next line's element, and 6.44's reader puts a break only after a line it has read, never before one: the next
// line was pulled up onto the typed text. The docs/patches fix makes a line start a new line. Just above a slide break it
// changed the deck, not only the text: "new line" landed right on top of `---`, which Markdown reads as a heading, so
// three slides became four. Gecko is the arm that fails unpatched; the others hold the fix to no change there.
test('@crosswidth @webkit-phone @gecko whole lines, typed over, keep the line and the slide break after them', async ({ page }) => {
	await openSource(page);
	const deck = '# One\n\nfirst line\nsecond line\n\n---\n\n# Two\n\nalpha\nbeta\ngamma\n\n---\n\n# Three';
	await setEditorContent(page, deck);
	await expect.poll(() => slideCount(page), { message: 'witness: the deck starts with three slides' }).toBe(3);
	/** Select from the start of `first` to the end of `last` with the keyboard, then type over them. */
	const replaceLines = async (first: string, last: string, text: string) => {
		const before = (await editorState(page))?.doc ?? '';
		const from = before.indexOf(first);
		const to = before.indexOf(last) + last.length;
		const lineOf = (pos: number) => before.slice(0, pos).split('\n').length - 1;
		await page.keyboard.press('ControlOrMeta+Home');
		for (let i = 0; i < lineOf(from); i++) await page.keyboard.press('ArrowDown');
		await expect.poll(async () => editorState(page).then((s) => s && `${s.from}..${s.to}`)).toBe(`${from}..${from}`);
		for (let i = lineOf(from); i < lineOf(to); i++) await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Shift+End');
		await expect.poll(async () => editorState(page).then((s) => s && `${s.from}..${s.to}`)).toBe(`${from}..${to}`);
		await page.keyboard.type(text);
		await expect.poll(async () => (await editorState(page))?.doc).toBe(before.slice(0, from) + text + before.slice(to));
	};
	await replaceLines('alpha', 'beta', 'x'); // the next line holds text
	await replaceLines('first line', 'second line', 'new line'); // the next line is the blank one above `---`
	await expect.poll(() => slideCount(page), { message: 'the slide break is still a slide break' }).toBe(3);
});
