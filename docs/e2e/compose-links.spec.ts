import type { Page } from '@playwright/test';
import { insertVia, openDeckInCompose, savedDeck } from './compose-insert';
import { expect, expectNotice, pressNotice, test } from './studio-fixture';

// Links in Compose, by pointing: the selection bar's Link button, a click on a link, and Insert → Link; and Insert → Check.
// engineering/decisions/2026-10-29-compose-links-markers-insert.md. Every write is held to the saved deck byte for byte.

const DECK = ['<!-- @meta{layout=content} -->', '', '## Launch', '', 'Read the [launch notes](https://example.com/notes) before Friday.', '', 'The plan is ready.'].join('\n');

/** The saved deck with a typed trailing space's no-break space read as a space: the browser types one at a line end, before any link code runs. */
const saved = async (page: Page) => (await savedDeck(page)).replace(/\u00a0/g, ' ');

const panel = (page: Page) => page.locator('[data-link-panel]');
const address = (page: Page) => panel(page).getByRole('textbox', { name: 'Link address' });

/** Select `word` in the Compose text by double-clicking it. */
async function selectWord(page: Page, word: string): Promise<void> {
	await page.locator('.cs-host .ProseMirror').getByText(word, { exact: false }).first().waitFor();
	const box = await page.evaluate((w) => {
		const walker = document.createTreeWalker(document.querySelector('.cs-host .ProseMirror') as Node, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const i = n.textContent?.indexOf(w) ?? -1;
			if (i < 0) continue;
			const r = document.createRange();
			r.setStart(n, i);
			r.setEnd(n, i + w.length);
			const b = r.getBoundingClientRect();
			return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
		}
		return null;
	}, word);
	if (!box) throw new Error(`no ${word}`);
	await page.mouse.dblclick(box.x, box.y);
}

test.describe('links in Compose', () => {
	test('@crosswidth the selection bar makes a selected word a link, and a bare host gains https', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openDeckInCompose(page, DECK);
		await selectWord(page, 'plan');
		await page.getByRole('toolbar', { name: 'Text formatting' }).getByRole('button', { name: 'Link' }).click();
		await expect(address(page)).toBeFocused();
		await address(page).fill('example.org/plan');
		await address(page).press('Enter');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('The plan is', 'The [plan](https://example.org/plan) is'));
		await expect(panel(page)).toHaveCount(0);
	});

	test('@smoke @phone-smoke @crosswidth @gecko @webkit-tablet @webkit-phone a click on a link shows its address; a new one changes only the address, and Remove keeps the words', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror a').first().click();
		await expect(address(page)).toHaveValue('https://example.com/notes');
		// The click leaves the caret in the text, not in the field.
		await expect(address(page)).not.toBeFocused();
		await address(page).fill('https://example.com/notes-v2');
		await panel(page).getByRole('button', { name: 'Done' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('notes)', 'notes-v2)'));
		await page.locator('.cs-host .ProseMirror a').first().click();
		await panel(page).getByRole('button', { name: 'Remove link' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('[launch notes](https://example.com/notes)', 'launch notes'));
	});

	test('an address a slide cannot carry is refused with the reason, and nothing is written', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror a').first().click();
		await address(page).fill('javascript:alert(1)');
		await address(page).press('Enter');
		await expect(panel(page).getByRole('alert')).toContainText('cannot link to a javascript: address');
		expect(await savedDeck(page)).toBe(DECK);
		await page.keyboard.press('Escape');
		await expect(panel(page)).toHaveCount(0);
		expect(await savedDeck(page)).toBe(DECK);
	});

	// The refusal adds a line to a panel that only just fitted under its link: it goes above the link, whole, with Done in reach.
	test('a link panel that grows near the foot of the window moves above the link, not off its edge', async ({ page }) => {
		await openDeckInCompose(page, `${DECK}\n\n- One\n- Two\n- Three\n- A [last link](https://example.com/last)`);
		const link = page.locator('.cs-host .ProseMirror a').last();
		await link.click();
		await expect(panel(page)).toBeVisible();
		const at = (await link.boundingBox()) as { y: number; height: number };
		const { height } = (await panel(page).boundingBox()) as { height: number };
		// 4px between link and panel, and the 8px a panel keeps from the window's edge.
		await page.setViewportSize({ width: page.viewportSize()?.width ?? 1440, height: Math.ceil(at.y + at.height + 4 + height + 8 + 4) });
		await expect(panel(page)).toHaveAttribute('data-side', 'bottom');
		await address(page).fill('javascript:alert(1)');
		await address(page).press('Enter');
		await expect(panel(page).getByRole('alert')).toBeVisible();
		await expect(panel(page)).toHaveAttribute('data-side', 'top');
		await expect(panel(page).getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
	});

	test('@crosswidth @webkit-phone Insert → Link at an empty caret writes a word to type over and links it', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror p').filter({ hasText: 'The plan is ready.' }).click();
		await page.keyboard.press('End');
		await page.keyboard.type(' See ');
		await insertVia(page, 'Link');
		await expect(address(page)).toBeFocused();
		await address(page).fill('https://example.com/plan');
		await address(page).press('Enter');
		await expect.poll(() => saved(page)).toBe(DECK.replace('The plan is ready.', 'The plan is ready. See [link](https://example.com/plan)'));
	});
});

// THE LIVE PANEL (Pentimento §3-4, owner's Escape rule, 2026-12-14): the address is written as it is typed. A tap outside keeps
// it, like Done. Escape takes back everything the panel wrote as one step, says "Changes discarded", and Undo brings it back.
test.describe('the link panel is live, and Escape takes it back', () => {
	test('@crosswidth typing writes the address; Escape takes it back with Undo on the note @gecko @webkit-tablet @webkit-phone', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror a').first().click();
		await address(page).fill('https://example.com/notes-v2');
		await expect.poll(() => savedDeck(page), 'the address is written as it is typed').toBe(DECK.replace('notes)', 'notes-v2)'));
		await address(page).press('Escape');
		await expect(panel(page)).toHaveCount(0);
		await expect.poll(() => savedDeck(page), 'Escape takes the edit back').toBe(DECK);
		await expectNotice(page, 'Changes discarded.');
		await pressNotice(page, 'Changes discarded.');
		await expect.poll(() => savedDeck(page), 'Undo brings it back, exactly as left').toBe(DECK.replace('notes)', 'notes-v2)'));
	});

	test('a tap outside keeps the address, like Done @gecko @webkit-tablet @webkit-phone', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror a').first().click();
		await address(page).fill('https://example.com/kept');
		// The heading above the link: the panel opens below the link and covers the paragraph under it.
		await page.locator('.cs-host .ProseMirror h2').filter({ hasText: 'Launch' }).click();
		await expect(panel(page)).toHaveCount(0);
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('notes)', 'kept)'));
	});

	test('a new link typed then cancelled leaves the words plain @gecko @webkit-tablet', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await selectWord(page, 'plan');
		await page.getByRole('toolbar', { name: 'Text formatting' }).getByRole('button', { name: 'Link' }).click();
		await address(page).fill('https://example.org/plan');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('The plan is', 'The [plan](https://example.org/plan) is'));
		await address(page).press('Escape');
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});
});

// Not on @webkit-phone where the test starts from the selection bar: a mouse double-click there does not raise it (as for
// the selection-bar test above). The panel itself runs on the phone in the other tests.
// Keystroke by keystroke, as a person types: every prefix that is an address a slide can carry is written on the way
// (`h`, `java`…), so what the panel keeps on the way out has to be judged again there (the checker on this change).
test.describe('the live link panel, typed a key at a time', () => {
	test('clearing an address and pressing Done removes the link and closes @gecko @webkit-tablet @webkit-phone', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror a').first().click();
		await address(page).click();
		await address(page).press('ControlOrMeta+a');
		await address(page).press('Backspace');
		await panel(page).getByRole('button', { name: 'Done' }).click();
		await expect(panel(page)).toHaveCount(0);
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('[launch notes](https://example.com/notes)', 'launch notes'));
	});

	test('a tap outside never keeps a half-typed address Done would refuse @gecko @webkit-tablet', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await selectWord(page, 'plan');
		await page.getByRole('toolbar', { name: 'Text formatting' }).getByRole('button', { name: 'Link' }).click();
		await address(page).pressSequentially('javascript:x');
		// On the way, `javascript` was an address a slide can carry (a relative path), so it was written.
		await expect.poll(() => savedDeck(page), 'the last valid prefix reached the deck').toContain('[plan](javascript)');
		await page.locator('.cs-host .ProseMirror h2').filter({ hasText: 'Launch' }).click();
		await expect(panel(page)).toHaveCount(0);
		await expect.poll(() => savedDeck(page), 'no prefix of the refused address is left in the deck').toBe(DECK);
	});

	test('a click on other text closes the panel and the next keystroke lands where the click put it @gecko @webkit-tablet @webkit-phone', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror a').first().click();
		await address(page).fill('https://example.com/moved');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('notes)', 'moved)'));
		// The end of the last paragraph: away from the link, and clear of the panel that opens under it.
		await page.locator('.cs-host .ProseMirror h2').filter({ hasText: 'Launch' }).click();
		await expect(panel(page)).toHaveCount(0);
		await page.keyboard.press('End');
		await page.keyboard.type('!');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('notes)', 'moved)').replace('## Launch', '## Launch!'));
	});

	test('Escape after typing an address a key at a time takes all of it back @gecko @webkit-tablet @webkit-phone', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror a').first().click();
		await address(page).click();
		await address(page).press('ControlOrMeta+a');
		await address(page).pressSequentially('https://example.org/x');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('https://example.com/notes', 'https://example.org/x'));
		await address(page).press('Escape');
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});
});

test.describe('Insert → Check', () => {
	test('@crosswidth writes the first answer at the caret and opens its panel', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-host .ProseMirror p').filter({ hasText: 'The plan is ready.' }).click();
		await page.keyboard.press('End');
		await page.keyboard.type(' ');
		await insertVia(page, 'Check');
		await expect.poll(() => saved(page)).toBe(DECK.replace('The plan is ready.', 'The plan is ready. `@check{pass}`'));
		await expect(page.locator('[data-slot="popover-content"], [data-slot="sheet-content"]').last().getByRole('radio').first()).toBeVisible();
	});
});
