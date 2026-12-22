import { deckSwitcher, editorText, expect, gotoStudio, test } from './studio-fixture';

// A CLICK MADE WHILE A MENU FADES OUT KEEPS ITS FOCUS. Radix hands focus back to a menu's trigger when the menu UNMOUNTS,
// after its exit animation (150 ms, and the fade stays under reduced motion). A click in the editor inside that window
// moved focus there, and the hand-back took it away again: the next keys went to the deck switcher, and the deck never
// got them (undo-switch-race.spec.ts, red under load: Escape on the deck menu, a click in the editor, Z lost). The shared
// popups now hand back only while focus is still theirs (ui/focus-return.ts `keepClaimedFocus`).
//
// The order is forced: the test holds the menu's exit animation for seconds, so the click always lands before the
// unmount, and the keys go only after it. Every wait is a signal (#32).

test.describe('a menu closing while the person clicks elsewhere @gecko', () => {
	test('the click keeps its focus, and what is typed next lands in the editor', async ({ page }) => {
		await gotoStudio(page);
		const editor = page.getByLabel('Deck source');
		await expect(editor).toBeVisible();
		// The deck menu's exit animation runs for seconds instead of 150 ms: the window the click must land in.
		await page.addStyleTag({ content: '[data-slot="dropdown-menu-content"][data-state="closed"] { animation-duration: 5s !important; }' });

		await deckSwitcher(page).click();
		const menu = page.getByRole('menu');
		await expect(menu).toBeVisible();
		await page.keyboard.press('Escape');
		// Closed and still fading: the hand-back has not run yet.
		await expect(menu).toHaveAttribute('data-state', 'closed');

		await editor.click();
		await expect(editor).toBeFocused();
		// The menu unmounts, and Radix's hand-back runs: in the effect cleanup of that commit, which React may flush just
		// after the node leaves the page. Two frames later it has run.
		await expect(menu).toHaveCount(0, { timeout: 15_000 });
		await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
		await expect(editor, 'the hand-back left the focus where the click put it').toBeFocused();

		await page.keyboard.press('ControlOrMeta+End');
		await page.keyboard.type('Z');
		await expect.poll(() => editorText(page, 'Deck source')).toMatch(/Z$/);
	});
});
