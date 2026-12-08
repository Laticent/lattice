import { expect, gotoStudio, persistedSource, setEditorContent, test } from './studio-fixture';

// A lint card's two buttons (editor-diagnostics.js `findingsToDiagnostics`): "Quick fix" fixes the one finding, and
// "Fix all N in this deck" fixes every finding of that rule as ONE undoable edit (lint-core `fixAllDetailed` with
// `only`). The deck is the owner's case (2026-12-07): old `<!-- say: … -->` comments, `note-key-retired`, which had a
// fix only in `lattice migrate notes`. A plain comment the author keeps must survive both buttons.

const LONG = 'This is the pattern side of my taste: the shapes I keep coming back to, slide after slide, year after year';
const DECK = [
	'# One',
	'',
	`<!-- say: ${LONG} -->`,
	'',
	'<!-- a plain comment I keep -->',
	'',
	'---',
	'',
	'# Two',
	'',
	'<!-- say: Second line. -->',
	'',
	'---',
	'',
	'# Three',
	'',
	'<!-- say: Third line. -->',
	'',
].join('\n');

/** The width at which `useBreakpoint` flips the Studio to a single swappable pane (editor-lint.spec.ts). */
const SINGLE_PANE_MAX_WIDTH = 699;

async function storedDeck(page: import('@playwright/test').Page): Promise<string> {
	const raw = await persistedSource(page);
	return raw.startsWith('"') ? JSON.parse(raw) : raw;
}

const errorOn = (page: import('@playwright/test').Page, needle: string) => page.locator('.cm-lintRange-error').filter({ hasText: needle }).first();

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
	const width = page.viewportSize()?.width;
	if (width !== undefined && width <= SINGLE_PANE_MAX_WIDTH) {
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(page.getByLabel('Deck source')).toBeVisible();
	}
});

test('@crosswidth @webkit-phone a lint card fixes one old say: comment, or all of them in one undo step', async ({ page }, testInfo) => {
	await setEditorContent(page, DECK);
	const mac = await page.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent));
	const undo = mac ? 'Meta+z' : 'Control+z';
	const shot = async (name: string) => {
		const path = testInfo.outputPath(name);
		await page.screenshot({ path });
		await testInfo.attach(name, { path, contentType: 'image/png' });
	};

	// The card: the message, and both buttons. Hover once the lint pass has marked all three lines.
	await expect(page.locator('.cm-lint-marker-error')).toHaveCount(3);
	await errorOn(page, 'say: Second line.').hover();
	const card = page.locator('.cm-tooltip-lint');
	// The message's backticked span draws as code, not as raw backticks (editor-diagnostics.js `messageNode`).
	await expect(card.locator('.cm-diagnosticText')).toHaveText('say: was removed, so Lattice ignores this comment.');
	await expect(card.locator('.cm-diagnosticText code')).toHaveText('say:');
	await expect(card.getByRole('button', { name: 'Quick fix' })).toBeVisible();
	await expect(card.getByRole('button', { name: 'Fix all 3 in this deck' })).toBeVisible();
	await shot('card-before.png');

	// Quick fix: this comment only.
	await card.getByRole('button', { name: 'Quick fix' }).click();
	await expect.poll(() => storedDeck(page)).toContain('<!-- @say{Second line.} -->');
	let src = await storedDeck(page);
	expect(src).toContain(`<!-- say: ${LONG} -->`);
	expect(src).toContain('<!-- say: Third line. -->');
	// …and it is one undo step.
	await page.keyboard.press(undo);
	await expect.poll(() => storedDeck(page)).toBe(DECK);

	// Fix all 3 in this deck: every say: comment, the long one included; the plain comment stays. The undo is written at
	// once and the lint pass after it lands later: wait for its three gutter markers (one per line), or the card is the one built for the
	// two left after the Quick fix ("Fix all 2", measured on webkit-phone; HARD RULE #32).
	await expect(page.locator('.cm-lint-marker-error')).toHaveCount(3);
	await errorOn(page, 'say: Third line.').hover();
	await page.locator('.cm-tooltip-lint').getByRole('button', { name: 'Fix all 3 in this deck' }).click();
	await expect.poll(() => storedDeck(page)).toContain('<!-- @say{Third line.} -->');
	src = await storedDeck(page);
	expect(src).toBe(DECK.replace(`<!-- say: ${LONG} -->`, `<!-- @say{${LONG}} -->`).replace('<!-- say: Second line. -->', '<!-- @say{Second line.} -->').replace('<!-- say: Third line. -->', '<!-- @say{Third line.} -->'));
	await expect(page.locator('.cm-lintRange-error')).toHaveCount(0);
	await page.mouse.move(0, 0);
	await shot('deck-after-fix-all.png');

	// One undo takes back the whole Fix all.
	await page.keyboard.press(undo);
	await expect.poll(() => storedDeck(page)).toBe(DECK);
});
