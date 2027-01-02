import type { Page } from '@playwright/test';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// A PHONE TURNED WHILE SOMEONE TYPES (#4792). Sideways the phone shows the slide alone, and `main` took the editor away for it: what was
// typed next was lost, 95 letters of 150 on the iPhone Simulator. The editor now keeps its one place in the page and the focus
// (StudioShell.tsx, use-turn-hold.ts). An engine here has no software keyboard: `inputmode` is what sends iOS's away, and the Simulator
// is where that was seen.

test.use({ hasTouch: true });

const UP = { width: 393, height: 780 };
const SIDE = { width: 780, height: 393 };
const DECK = '# Turn\n\nBody one.\n\n---\n\n# Two\n\nBody two.';

const line = (page: Page) => page.evaluate(() => (window as unknown as { __feybonFiloProbe?: () => { source: string } }).__feybonFiloProbe?.().source.split('\n').find((l) => l.startsWith('Body one')));
/** The element that is typed in, kept to compare: the same one, still in the page and focused. */
const mark = (page: Page) => page.evaluate(() => void Object.assign(window, { __typedIn: document.activeElement, __frame: document.querySelector('#studio-pane-preview iframe') }));
const still = (page: Page) => page.evaluate(() => {
	const w = window as unknown as { __typedIn: Element; __frame: Element };
	return { editor: document.activeElement === w.__typedIn && w.__typedIn.isConnected, slide: document.querySelector('#studio-pane-preview iframe') === w.__frame };
});
const keyboard = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('inputmode') ?? 'shown');
const cinema = (page: Page) => page.locator('[data-cinema-stage]');

async function openAt(page: Page, mode: 'Source' | 'Compose', deck = DECK) {
	await page.setViewportSize(UP);
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await setEditorContent(page, deck);
	await expect.poll(() => line(page)).toBe(deck.split('\n')[2]);
	if (mode === 'Compose') {
		await page.getByRole('button', { name: /^Compose/ }).first().click();
		await page.locator('.cs-host .ProseMirror p', { hasText: 'Body one' }).click();
	} else await page.locator('.cm-line', { hasText: 'Body one' }).click();
	await page.keyboard.press('End');
	await mark(page);
}

for (const mode of ['Source', 'Compose'] as const) {
	test(`in ${mode}, a turn while typing keeps every letter, and the keyboard goes and comes back @mobile @webkit-phone @gecko`, async ({ page }) => {
		await openAt(page, mode);
		await page.keyboard.type('abcde');
		await page.setViewportSize(SIDE);
		await page.keyboard.type('fghij');
		await expect(cinema(page)).toBeVisible();
		await page.keyboard.type('klmno');
		await expect.poll(() => line(page)).toBe('Body one.abcdefghijklmno');
		await expect.poll(() => keyboard(page)).toBe('none');
		// Typing that goes on after a pause is not lost either.
		await page.keyboard.type('pq');
		await expect.poll(() => line(page)).toBe('Body one.abcdefghijklmnopq');

		await page.setViewportSize(UP);
		await expect(cinema(page)).toHaveCount(0);
		expect(await keyboard(page)).toBe('shown');
		await page.keyboard.type('xyz');
		await expect.poll(() => line(page)).toBe('Body one.abcdefghijklmnopqxyz');
		expect(await still(page)).toEqual({ editor: true, slide: true });
	});
}

for (const mode of ['Source', 'Compose'] as const) {
	// Safari reads `inputmode` for certain only when a field gets the focus, so the editor leaves and comes back in one go (use-turn-hold.ts).
	for (const what of ['a caret', 'a selection'] as const) {
		test(`in ${mode}, the keyboard is sent away by way of another field, and ${what}, the undo and the editor notice nothing @webkit-phone`, async ({ page }) => {
			await openAt(page, mode);
			if (what === 'a selection') await page.keyboard.press('Shift+ArrowLeft');
			await page.evaluate(() => {
				const w = window as unknown as { __went: string[]; __heard: string[] };
				w.__went = [];
				w.__heard = [];
				const focus = HTMLElement.prototype.focus;
				HTMLElement.prototype.focus = function (...a) {
					if (!this.closest('[data-undo-doorbell]')) w.__went.push(`${this === (window as unknown as { __typedIn: Element }).__typedIn ? 'the editor' : this.tagName}, ${this.getAttribute('inputmode')}`);
					focus.apply(this, a);
				};
				for (const type of ['blur', 'focusout']) document.activeElement?.addEventListener(type, (e) => !((e as FocusEvent).relatedTarget as Element | null)?.closest('[data-undo-doorbell]') && w.__heard.push(type));
			});
			const selected = () => page.evaluate(() => [getSelection()?.toString(), getSelection()?.anchorOffset, getSelection()?.focusOffset]);
			const before = await selected();
			await page.setViewportSize(SIDE);
			await expect.poll(() => keyboard(page)).toBe('none');
			await expect.poll(() => page.evaluate(() => (window as unknown as { __went: string[] }).__went)).toEqual(['INPUT, none', 'the editor, none']);
			expect(await selected()).toEqual(before);
			expect(await still(page)).toEqual({ editor: true, slide: true });
			await page.setViewportSize(UP);
			await expect(cinema(page)).toHaveCount(0);
			expect(await keyboard(page)).toBe('shown');
			expect(await selected()).toEqual(before);
			expect(await page.evaluate(() => (window as unknown as { __heard: string[] }).__heard)).toEqual([]);
			await page.keyboard.type('xyz');
			await expect.poll(() => line(page)).toBe(what === 'a caret' ? 'Body one.xyz' : 'Body onexyz');
			await page.keyboard.press('ControlOrMeta+z');
			await expect.poll(() => line(page)).toBe('Body one.');
		});
	}
}

test('turned with nobody typing, the hidden editor is out of reach, and no keyboard comes on the turn back @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Source');
	await page.evaluate(() => (document.activeElement as HTMLElement).blur());
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	expect(await page.locator('[data-pane-role="editor"]').evaluate((e) => [(e as HTMLElement).inert, getComputedStyle(e).visibility])).toEqual([true, 'hidden']);
	await page.setViewportSize(UP);
	await expect(cinema(page)).toHaveCount(0);
	expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('a window that crosses the phone width keeps the editor, its caret and the slide @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Source');
	await page.keyboard.type('ab');
	for (const [i, size] of [{ width: 820, height: 1100 }, { width: 1440, height: 900 }, { width: 600, height: 900 }].entries()) {
		await page.setViewportSize(size);
		await page.keyboard.type(String(i));
	}
	await expect.poll(() => line(page)).toBe('Body one.ab012');
	expect(await still(page)).toEqual({ editor: true, slide: true });
});

test('a selection, and what was undone with, outlast a turn @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Compose');
	await page.keyboard.type('QQ');
	await page.keyboard.press('Shift+ArrowLeft');
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await expect.poll(() => keyboard(page)).toBe('none');
	await page.setViewportSize(UP);
	await expect(cinema(page)).toHaveCount(0);
	expect(await page.evaluate(() => String(getSelection()))).toBe('Q');
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => line(page)).toBe('Body one.');
});

// Once the typing is over the phone's own keyboard is gone: a key comes from a hardware one, and sideways it is for the slide.
for (const mode of ['Source', 'Compose'] as const) {
	test(`in ${mode}, sideways after typing, arrows turn the slides and Backspace takes nothing away unseen @mobile @webkit-phone @gecko`, async ({ page }) => {
		await openAt(page, mode);
		await page.keyboard.type('ab');
		await page.setViewportSize(SIDE);
		await expect.poll(() => keyboard(page)).toBe('none');
		const live = page.locator('[data-cinema-stage] [aria-live="polite"]').last();
		await page.keyboard.press('Backspace');
		await expect(live).toHaveText('Slide 1 of 2');
		await page.keyboard.press('ArrowRight');
		await expect(live).toHaveText('Slide 2 of 2');
		await page.keyboard.press('ArrowLeft');
		await expect(live).toHaveText('Slide 1 of 2');
		expect(await line(page)).toBe('Body one.ab');
	});

	test(`in ${mode}, sideways with text selected, a key takes none of it away @mobile @webkit-phone @gecko`, async ({ page }) => {
		for (const key of ['x', 'Space', 'Enter']) {
			await openAt(page, mode);
			for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
			await page.setViewportSize(SIDE);
			await expect.poll(() => keyboard(page)).toBe('none');
			await page.keyboard.press(key);
			await expect(page.locator('[data-pane-role="editor"]')).toHaveAttribute('data-pane-off', '');
			expect(await line(page), key).toBe('Body one.');
		}
	});
}

test('a turn while typing in a link keeps the link and the letters @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Compose', `${DECK.replace('Body one.', 'Body one, [the link](https://example.com) here.')}`);
	await page.keyboard.press('Home');
	for (let i = 0; i < 'Body one, the'.length; i++) await page.keyboard.press('ArrowRight');
	await page.keyboard.type('AB');
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await page.keyboard.type('C');
	await expect.poll(() => line(page)).toBe('Body one, [theABC link](https://example.com) here.');
	await expect.poll(() => keyboard(page)).toBe('none');
	await page.keyboard.type('D');
	await expect.poll(() => line(page)).toBe('Body one, [theABCD link](https://example.com) here.');
});

test('sideways after typing, none of the hidden editor\'s controls can be reached @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Compose');
	await page.setViewportSize(SIDE);
	await expect.poll(() => keyboard(page)).toBe('none');
	const editor = page.locator('[data-pane-role="editor"]');
	expect(await editor.locator('button').count()).toBeGreaterThan(5);
	await expect(editor.getByRole('button')).toHaveCount(0);
	// On a button when the phone turns, the person was not typing: nothing is held.
	await page.setViewportSize(UP);
	await expect(cinema(page)).toHaveCount(0);
	await editor.getByRole('button', { name: 'Delete slide' }).first().focus();
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('a menu that is open when the phone turns does not stay over the slide @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Compose');
	await page.locator('[data-pane-role="editor"]').getByRole('button', { name: 'Insert', exact: true }).click();
	await expect(page.getByRole('menu')).toBeVisible();
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await expect(page.getByRole('menu')).toHaveCount(0);
});

test('the layout picker stays open and in use when the phone turns @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Compose');
	await page.locator('[data-pane-role="editor"]').getByRole('button', { name: /Change layout/ }).first().click();
	const picker = page.getByRole('dialog');
	await expect(picker).toBeVisible();
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await expect(picker).toBeVisible();
	await page.setViewportSize(UP);
	await expect(cinema(page)).toHaveCount(0);
	await expect(picker).toBeVisible();
});

test('a note typed while the phone turns is in the deck at once, and typing in it goes on @mobile @webkit-phone @gecko', async ({ page }) => {
	const deck = () => page.evaluate(() => (window as unknown as { __feybonFiloProbe?: () => { source: string } }).__feybonFiloProbe?.().source ?? '');
	await openAt(page, 'Compose');
	await page.locator('.cs-host .cs-notes-add-btn').first().click();
	await expect(page.locator('.cs-comment-field')).toBeFocused();
	await mark(page);
	await page.keyboard.type('note ab ');
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await expect.poll(deck).toContain('note ab');
	await page.keyboard.type('cd ');
	await expect.poll(() => keyboard(page)).toBe('none');
	await expect.poll(deck).toContain('note ab cd');
	await page.setViewportSize(UP);
	await expect(cinema(page)).toHaveCount(0);
	await page.keyboard.type('ef');
	expect(await still(page)).toEqual({ editor: true, slide: true });
	await expect(page.locator('.cs-comment-field')).toHaveValue('note ab cd ef');
});

test('an empty note stays open for the letters that come after the turn @mobile @webkit-phone @gecko', async ({ page }) => {
	await openAt(page, 'Compose');
	await page.locator('.cs-host .cs-notes-add-btn').first().click();
	await expect(page.locator('.cs-comment-field')).toBeFocused();
	await page.setViewportSize(SIDE);
	await expect.poll(() => keyboard(page)).toBe('none');
	await page.keyboard.type('late');
	await expect(page.locator('.cs-comment-field')).toHaveValue('late');
});

// WebKit moves only an element with a role to its `aria-owns` place. Without one, an iPhone's accessibility tree held the text twice, before the
// slide and after it (the Simulator run on 0bedad540). Playwright's own snapshot leaves `aria-owns` out, so the two halves are asked for here.
test('held behind the slide, the editor is one named group that is read after the slide @mobile @webkit-phone @gecko', async ({ page }) => {
	const group = page.getByRole('group', { name: 'Editor, behind the slide' });
	const owner = page.locator('[aria-owns]').filter({ has: page.locator('[data-pane-role="editor"]') });
	for (const surface of ['Source', 'Compose'] as const) {
		await openAt(page, surface);
		await expect(group).toHaveCount(0);
		await page.setViewportSize(SIDE);
		await expect(cinema(page)).toBeVisible();
		await expect(group).toHaveCount(1);
		await expect(owner).toHaveAttribute('aria-owns', (await group.getAttribute('id')) ?? 'no id');
		await page.setViewportSize(UP);
		await expect(cinema(page)).toHaveCount(0);
		await expect(group).toHaveCount(0);
		await expect(owner).toHaveCount(0);
	}
});

test('held behind the slide, a deck with code, a table, a link and a note lists none of its controls @mobile @webkit-phone @gecko', async ({ page }) => {
	const deck = '# Turn\n\nBody one.\n\n```js\nlet a = 1;\n```\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [ ] A task, and a [link](https://example.com)\n\n<!-- @say{A note} -->\n\n---\n\n# Two\n';
	await openAt(page, 'Compose', deck);
	const controls = page.locator('[data-pane-role="editor"]').getByRole('button');
	await expect(controls.filter({ visible: true }).first()).toBeVisible();
	await expect(page.getByRole('button', { name: /^Fence language/ })).toBeVisible();
	await page.setViewportSize(SIDE);
	await expect(page.getByRole('group', { name: 'Editor, behind the slide' })).toHaveCount(1);
	await expect(controls).toHaveCount(0);
	// Typing in the code itself takes nothing out of the deck with the hidden button.
	await page.setViewportSize(UP);
	await expect(cinema(page)).toHaveCount(0);
	await page.locator('.cs-host .ProseMirror pre code').first().click();
	await page.keyboard.press('End');
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await page.keyboard.type('// typed');
	await expect.poll(() => page.evaluate(() => (window as unknown as { __feybonFiloProbe?: () => { source: string } }).__feybonFiloProbe?.().source ?? '')).toContain('```js\nlet a = 1;// typed\n```');
});
