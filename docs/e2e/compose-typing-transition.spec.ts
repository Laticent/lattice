import type { Page } from '@playwright/test';
import { openDeckInCompose, savedDeck } from './compose-insert';
import { editorFocusSettled, expect, pressSettled, studioUndo, test, toSourceIfCompose } from './studio-fixture';

// COMPOSE'S TYPING IS A TRANSITION (StudioShell.tsx setSourceFromCompose), as Source's is (studio-typing-transition.spec.ts):
// the letter is on screen before the shell renders it, and the shell's `source` can trail the editor by a few keys. The first
// test pins the CAUSE of the speed, never a time: a key leaves the shell with the text still pending. The rest pin what
// that must not cost: a lost or reordered letter, a moved caret, a changed undo step, an action on older text.
// engineering/decisions/2026-12-27-compose-typing-transition.md.

const DECK = ['<!-- @meta{layout=content} -->\n\n# One\n\nBody one.', '<!-- @meta{layout=content} -->\n\n# Two\n\nBody two.', '<!-- @meta{layout=content} -->\n\n# Three\n\nBody three.'].join('\n\n---\n\n');
const slides = (page: Page) => page.locator('.cs-host .cs-slide');
type Shell = { filo: string | null; source: string; echoes: number };

/** The caret at the end of slide `i`'s body, settled (filo-compose.spec.ts `caretInBody` says why). */
async function caretInBody(page: Page, i: number): Promise<void> {
	await slides(page).nth(i).locator('p').last().click();
	await editorFocusSettled(page);
	await pressSettled(page, 'End');
}

/** Chromium also runs 6x slower, which widens every gap between a key and the shell's render of it. */
async function throttled(page: Page, browserName: string): Promise<void> {
	if (browserName !== 'chromium') return;
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
}

const caret = (page: Page) => page.evaluate(() => (window as unknown as { __feybonComposeProbe: () => { selection: { slide: number; line: string; offset: number } | null } }).__feybonComposeProbe().selection);

/** In ONE page task: `text` goes in at the caret, ProseMirror reads it (its observer runs in a microtask), then `el` is
 *  pressed. No render of the typed text can land in between, so the press meets the typing still in flight. */
async function typeThenPress(el: Element, text: string): Promise<void> {
	document.execCommand('insertText', false, text);
	await Promise.resolve();
	const pending = (window as unknown as { __feybonFiloProbe: () => Shell }).__feybonFiloProbe();
	if (!pending.source.includes(text)) throw new Error('the editor had not taken the text in: the race this pins was not set up');
	el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
	el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
	(el as HTMLElement).click();
}

for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`Compose typing in flight ${tag}`, () => {
	test('a key does not wait for the shell: its text is still pending when the letter is in the editor', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		await page.evaluate(() => {
			const w = window as unknown as { __atLetter: number[]; __feybonFiloProbe: () => Shell };
			w.__atLetter = [];
			// Made after ProseMirror's own observer, so it runs after ProseMirror has taken the letter in and emitted it.
			new MutationObserver((ms) => {
				if (ms.some((m) => m.type === 'characterData' || m.addedNodes.length)) w.__atLetter.push(w.__feybonFiloProbe().echoes);
			}).observe(document.querySelector('.cs-host .ProseMirror') as Element, { subtree: true, characterData: true, childList: true });
		});
		await page.keyboard.type('abcde');
		await expect(slides(page).nth(1)).toContainText('Body two.abcde');
		const seen = await page.evaluate(() => (window as unknown as { __atLetter: number[] }).__atLetter);
		expect(Math.max(...seen), 'every key was rendered by the whole shell before the editor was free').toBeGreaterThan(0);
		// And the shell catches up, with nothing left pending.
		await expect.poll(() => page.evaluate(() => (window as unknown as { __feybonFiloProbe: () => Shell }).__feybonFiloProbe().echoes)).toBe(0);
	});

	test('the next plain key does not force the shell to catch up; a shortcut does', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		// One page task again: a letter is in flight, then a keydown reaches the shell's capture listener (`catchUpEditor`).
		const seen = await page.evaluate(async () => {
			const pending = () => (window as unknown as { __feybonFiloProbe: () => Shell }).__feybonFiloProbe().echoes;
			const pm = document.querySelector('.cs-host .ProseMirror') as Element;
			document.execCommand('insertText', false, 'x');
			await Promise.resolve();
			const typed = pending();
			pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true, cancelable: true }));
			const plain = pending();
			pm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, bubbles: true, cancelable: true }));
			return { typed, plain, shortcut: pending() };
		});
		expect(seen, 'pending texts after the letter, after a plain key, after a shortcut').toEqual({ typed: 1, plain: 1, shortcut: 0 });
	});

	test('fast typing loses and reorders nothing, and the caret stays at its end', async ({ page, browserName }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		await throttled(page, browserName);
		const words = ' the quick brown fox jumps over the lazy dog 0123456789';
		await page.keyboard.type(words);
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK.replace('Body two.', `Body two.${words}`));
		expect(await caret(page)).toMatchObject({ slide: 1, line: `Body two.${words}`, offset: `Body two.${words}`.length });
	});

	test('a paste followed at once by typing keeps both, in order', async ({ page, browserName }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		await throttled(page, browserName);
		await page.evaluate(() => {
			const data = new DataTransfer();
			data.setData('text/plain', ' PASTED');
			document.querySelector('.cs-host .ProseMirror')?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
		});
		await page.keyboard.type(' then typed');
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK.replace('Body two.', 'Body two. PASTED then typed'));
	});

	test('two edits typed back to back in two slides are two undo steps', async ({ page, browserName }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		await throttled(page, browserName);
		await page.keyboard.insertText(' SECOND');
		await slides(page).nth(0).locator('p').last().click();
		await editorFocusSettled(page);
		await pressSettled(page, 'End');
		await page.keyboard.insertText(' FIRST');
		await expect(slides(page).nth(0)).toContainText('Body one. FIRST');
		await studioUndo(page).click();
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK.replace('Body two.', 'Body two. SECOND'));
		await studioUndo(page).click();
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK);
	});

	test('switching to Source right after typing carries the last keys', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		await page.getByRole('button', { name: 'Markdown source' }).filter({ visible: true }).first().evaluate(typeThenPress, ' KEEPME');
		await expect.poll(() => page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile?: { root?: { view?: { state: { doc: { toString(): string } } } } } } | null)?.cmTile?.root?.view?.state.doc.toString() ?? '')).toBe(DECK.replace('Body two.', 'Body two. KEEPME'));
		await toSourceIfCompose(page);
		await expect.poll(() => savedDeck(page)).toContain('KEEPME');
	});

	test('an undo right after typing takes back exactly that typing', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		await studioUndo(page).evaluate(typeThenPress, ' GONE');
		await expect(slides(page).nth(1)).not.toContainText('GONE');
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});

	test('leaving the page right after typing saves the last keys', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		await page.evaluate(async () => {
			document.execCommand('insertText', false, ' SAVEME');
			await Promise.resolve();
			window.dispatchEvent(new Event('pagehide'));
		});
		expect(await savedDeck(page)).toContain('Body two. SAVEME');
	});
});

// The browser's own IME pipeline, through the DevTools protocol (Chromium only; no device's IME is claimed here).
test('an IME composition typed around keeps every letter in place', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'the DevTools protocol drives the IME in Chromium only');
	await openDeckInCompose(page, DECK);
	await caretInBody(page, 1);
	await throttled(page, browserName);
	const cdp = await page.context().newCDPSession(page);
	await page.keyboard.type(' ab');
	for (const text of ['に', 'にほ', 'にほん']) await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
	await cdp.send('Input.insertText', { text: '日本' });
	await page.keyboard.type('cd');
	await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK.replace('Body two.', 'Body two. ab日本cd'));
});
