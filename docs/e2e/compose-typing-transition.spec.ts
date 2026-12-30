import type { Page } from '@playwright/test';
import { openDeckInCompose, savedDeck } from './compose-insert';
import { deckSwitcher, editorFocusSettled, expect, pressSettled, studioUndo, test, toSourceIfCompose } from './studio-fixture';

// COMPOSE'S TYPING IS A TRANSITION (StudioShell.tsx takeTyping), as Source's is (studio-typing-transition.spec.ts):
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
	if (!pending.source.includes(text) || pending.echoes === 0) throw new Error('the text is not in flight: the race this pins was not set up');
	el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
	el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
	(el as HTMLElement).click();
}

/** Every deck's saved text, by its storage key. */
const savedDecks = (page: Page) =>
	page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith('feybon-studio-src-')).map((k) => [k, JSON.parse(localStorage.getItem(k) as string) as string])));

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
		// A real copy and a real paste, by keyboard. A made-up ClipboardEvent carries no data in Firefox.
		await pressSettled(page, 'Shift+Home');
		await page.keyboard.press('ControlOrMeta+c');
		await pressSettled(page, 'End');
		await throttled(page, browserName);
		await page.keyboard.press('ControlOrMeta+v');
		await page.keyboard.type(' then typed');
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK.replace('Body two.', 'Body two.Body two. then typed'));
	});

	test('two edits in two slides that reach the shell in one render are two undo steps', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await caretInBody(page, 1);
		// One page task, and no press between the edits: a press would render the first one and hide what this pins.
		const inFlight = await page.evaluate(async () => {
			document.execCommand('insertText', false, ' SECOND');
			await Promise.resolve();
			const first = [...document.querySelectorAll('.cs-host .cs-slide')][0].querySelectorAll('p');
			const p = first[first.length - 1];
			getSelection()?.collapse(p, p.childNodes.length);
			document.execCommand('insertText', false, ' FIRST');
			await Promise.resolve();
			return (window as unknown as { __feybonFiloProbe: () => Shell }).__feybonFiloProbe().echoes;
		});
		expect(inFlight, 'both edits are in flight together').toBe(2);
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK.replace('Body two.', 'Body two. SECOND').replace('Body one.', 'Body one. FIRST'));
		await studioUndo(page).click();
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK.replace('Body two.', 'Body two. SECOND'));
		await studioUndo(page).click();
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(DECK);
	});

	test('a note saved as its field loses the focus is not left pending, so a click after it finds it', async ({ page }) => {
		await openDeckInCompose(page, DECK.replace('Body two.', 'Body two.\n\n<!-- @note{a plain note.} -->'));
		await page.locator('.cs-host .cs-comment', { hasText: 'note' }).click();
		const field = page.getByRole('textbox', { name: 'note text' });
		await expect(field).toBeFocused();
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.type('NEWNOTE');
		// The press has already caught up when the blur saves the note, so the save itself must not trail.
		const seen = await field.evaluate(async (el) => {
			const shell = () => (window as unknown as { __feybonFiloProbe: () => Shell }).__feybonFiloProbe();
			const before = shell().source.includes('NEWNOTE');
			(el as HTMLElement).blur();
			await Promise.resolve();
			await Promise.resolve();
			return { before, saved: shell().source.includes('NEWNOTE'), pending: shell().echoes };
		});
		expect(seen).toEqual({ before: false, saved: true, pending: 0 });
	});

	test('a key typed right after a note is saved adds no undo step of its own making', async ({ page }) => {
		const deck = DECK.replace('Body two.', 'Body two.\n\n<!-- @note{a plain note.} -->');
		await openDeckInCompose(page, deck);
		await page.locator('.cs-host .cs-comment', { hasText: 'note' }).click();
		const field = page.getByRole('textbox', { name: 'note text' });
		await expect(field).toBeFocused();
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.type('NEWNOTE');
		// One page task: the note's save waits for React's next task, and a key lands in the text before it. React then renders
		// the save alone, a text the author has already typed past, and the undo history must not take that render as a change.
		await field.evaluate(async (el) => {
			(el as HTMLElement).blur();
			await Promise.resolve();
			await Promise.resolve();
			(document.querySelector('.cs-host .ProseMirror') as HTMLElement).focus();
			const p = document.querySelectorAll('.cs-host .cs-slide')[0].querySelector('p') as Element;
			getSelection()?.collapse(p, p.childNodes.length);
			document.execCommand('insertText', false, ' KEY');
			await Promise.resolve();
			if (!(window as unknown as { __feybonFiloProbe: () => Shell }).__feybonFiloProbe().echoes) throw new Error('the key is not in flight: the race this pins was not set up');
		});
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(deck.replace('a plain note.', 'NEWNOTE').replace('Body one.', 'Body one. KEY'));
		await studioUndo(page).click();
		await expect.poll(() => savedDeck(page), { timeout: 20_000 }).toBe(deck);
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

	test('switching decks right after typing keeps the last keys in the deck they were typed in, and only there', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await expect.poll(() => savedDeck(page)).toBe(DECK);
		const [mine] = Object.entries(await savedDecks(page)).find(([, text]) => text === DECK) as [string, string];
		await caretInBody(page, 1);
		// The 400 ms autosave (use-local-save.ts) is held from here on, so the switch itself is the only thing that can save the letter.
		await page.evaluate(() => {
			const later = window.setTimeout.bind(window);
			window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => later(fn, ms === 400 ? 2 ** 31 - 1 : ms, ...args)) as typeof window.setTimeout;
		});
		await deckSwitcher(page).evaluate(typeThenPress, ' KEEPME');
		await page.getByRole('menuitem', { name: 'New deck' }).click();
		await expect(deckSwitcher(page)).toContainText('Untitled deck');
		await expect.poll(async () => (await savedDecks(page))[mine], { timeout: 20_000 }).toBe(DECK.replace('Body two.', 'Body two. KEEPME'));
		await expect(page.locator('.cs-host .ProseMirror')).not.toContainText('KEEPME');
		const { [mine]: _, ...others } = await savedDecks(page);
		expect(Object.values(others).filter((text) => text.includes('KEEPME')), 'the last keys were saved in another deck').toEqual([]);
	});

	test('closing the tab right after a letter keeps the letter', async ({ page, context, browserName }) => {
		await openDeckInCompose(page, DECK);
		await expect.poll(() => savedDeck(page)).toBe(DECK);
		await caretInBody(page, 1);
		await throttled(page, browserName);
		await page.keyboard.type(' LAST');
		// `runBeforeUnload` closes it as a person does, with the page's leaving handlers run. Without it the page is dropped.
		page.on('dialog', (d) => void d.accept());
		const closed = page.waitForEvent('close');
		await page.close({ runBeforeUnload: true });
		await closed;
		const next = await context.newPage();
		await next.goto('/404.html'); // the same storage, and no Studio to write to it
		expect(await savedDeck(next)).toBe(DECK.replace('Body two.', 'Body two. LAST'));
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
