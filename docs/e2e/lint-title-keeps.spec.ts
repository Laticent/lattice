import type { Page } from '@playwright/test';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// THE LINT CARD KEEPS A TITLE YOU TYPED (design/editorial.md §Studio buttons that commit; the audit's fix 2,
// engineering/decisions/2026-12-14-studio-action-semantics.md). The `title-missing` card is CodeMirror's hover card: it
// closes when the mouse leaves it, with no blur and no button. Before this fix a typed title went with it. A field you
// type in is an inline field, so leaving keeps and Escape puts the old text back; an untouched guess is still written
// only by Done.
//
// Desktop width only: below 700px the source editor is a swapped pane with no hover, and a phone has no hover card.
//
// The slide sits in a lens: `title-missing` warns only for a slide a lens addresses (#4261, 3f006c0; lib/authoring/rules.md).

const DECK = ['---', 'palette: indaco', '---', '', '<!-- @meta{lens=brief} -->', '', 'A paragraph with no heading above it.', ''].join('\n');

/** The source editor's whole text, read through the live view. */
const editorText = (page: Page) =>
	page.evaluate(() => {
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror's view through its DOM handle.
		const view = (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
		return view ? String(view.state.doc) : '';
	});

/** Open the `title-missing` card by hovering its underline; return the card's title field. */
async function openTitleCard(page: Page) {
	await setEditorContent(page, DECK);
	const field = page.getByRole('textbox', { name: 'Slide title' });
	await expect(async () => {
		await page.mouse.move(0, 0);
		await page.locator('.cm-lintRange-warning').first().hover();
		await expect(field).toBeVisible({ timeout: 1500 });
	}).toPass({ timeout: 15_000 });
	return field;
}

/** Leave the card the way a reader does: the mouse goes elsewhere, and the card closes. */
async function walkAway(page: Page) {
	await page.mouse.move(2, 2);
	await expect(page.locator('.cm-tooltip-lint')).toHaveCount(0);
}

test.describe('the lint card keeps a title you typed', () => {
	test.beforeEach(async ({ page }) => {
		const width = page.viewportSize()?.width;
		test.skip(width !== undefined && width < 700, 'the hover card is a desktop surface');
		await gotoStudio(page);
	});

	test('@crosswidth @gecko @webkit-tablet typing a title, then moving away, writes it into the slide', async ({ page }) => {
		const field = await openTitleCard(page);
		await field.fill('Customer voice');
		await walkAway(page);
		await expect.poll(() => editorText(page)).toContain('Customer voice');
	});

	test('@crosswidth @gecko @webkit-tablet Escape puts the guess back, and moving away then writes nothing', async ({ page }) => {
		const field = await openTitleCard(page);
		const guess = await field.inputValue();
		await field.fill('Wrong words');
		await field.press('Escape');
		await walkAway(page);
		// Wait for work done: the card is gone and a second pass of the lint has run, so a late write would be here.
		await expect(page.locator('.cm-lintRange-warning').first()).toBeVisible();
		expect(await editorText(page)).not.toContain('Wrong words');
		if (guess) expect(await editorText(page)).not.toContain(`# ${guess}`);
	});

	test('@crosswidth @gecko @webkit-tablet an untouched guess is not written when the card closes', async ({ page }) => {
		await openTitleCard(page);
		await walkAway(page);
		await expect(page.locator('.cm-lintRange-warning').first()).toBeVisible();
		expect(await editorText(page)).toBe(DECK);
	});
});
