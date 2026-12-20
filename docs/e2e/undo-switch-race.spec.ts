import { expect, type Page } from '@playwright/test';
import { deckSwitcher, expectNotice, gotoStudio, waitForStudioPaint } from './studio-fixture';
import { deckEditorText, onVault, test, type } from './vault-profile';

// AN UNDO WHOSE DECK SWITCH HAS NOT RENDERED WHEN THE SHELF'S READ SETTLES (#4318; a data loss on main before it). Delete
// the open deck while the shelf has not read the next one: the Studio waits for the shelf before showing that deck
// (StudioShell `afterDeckGone`). Press Undo, and let the shelf's read settle in the same task, before the Undo's switch
// renders. The keystroke that follows must land in the deck the Undo brought back. Before the fix the editor filled with
// the next deck's text under the restored deck's id, and the keystroke saved it over that deck.
//
// The order is forced with the e2e build's shelf hold (deck-shelf-io.ts `shelfHold`): the shelf stops after reading the
// vault, before any deck reaches it, and the release lets it finish within one task. Every wait is a signal (#32).
// A persistent profile (vault-profile.ts): WebKit refuses OPFS in an ephemeral context.

// A vault profile per test, as deck-vault.spec.ts: the boot move alone can take most of a minute on a loaded machine.
test.describe.configure({ timeout: 180_000 });

const NEXT = { id: 'race-next', title: 'Next deck', text: '# Next deck\n\n- the next deck only\n' };
const DOOMED = { id: 'race-doomed', title: 'Doomed deck', text: '# Doomed deck\n\n- keep me\n' };

/** Both decks in the vault, NEXT first in the list (the deck a delete of DOOMED moves to), DOOMED open. */
async function seedTwoVaultDecks(page: Page) {
	await onVault(page);
	await gotoStudio(page);
	await page.evaluate(
		({ next, doomed }) => {
			localStorage.setItem('lattice-studio-deck-index', JSON.stringify([next, doomed].map((d) => ({ id: d.id, title: d.title, builtin: false }))));
			localStorage.setItem(`lattice-studio-src-${next.id}`, JSON.stringify(next.text));
			localStorage.setItem(`lattice-studio-src-${doomed.id}`, JSON.stringify(doomed.text));
			localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: doomed.id, slideIndex: 0 }));
			sessionStorage.removeItem('lattice-studio-tab-deck'); // a seed is a new tab's state: no deck of its own (open-deck-per-tab)
			history.replaceState(history.state, '', location.pathname + location.hash); // nor an address naming one (?deck=, 2026-12-20-studio-deck-in-the-url.md)
		},
		{ next: NEXT, doomed: DOOMED },
	);
	await page.reload();
	await waitForStudioPaint(page);
	// The boot move takes both into the vault: their localStorage copies go, and the index marks them.
	await expect
		.poll(
			() =>
				page.evaluate((ids) => {
					const idx = JSON.parse(localStorage.getItem('lattice-studio-deck-index') ?? '[]') as { id: string; vault?: boolean }[];
					return ids.every((id) => idx.some((e) => e.id === id && e.vault) && localStorage.getItem(`lattice-studio-src-${id}`) === null);
				}, [NEXT.id, DOOMED.id]),
			{ timeout: 60_000 },
		)
		.toBe(true);
}

test.describe('an Undo while the shelf is still reading the next deck @crosswidth @webkit-phone @gecko', () => {
	test('the keystroke after the Undo lands in the restored deck, never the next deck text', async ({ profile }) => {
		const page = await profile.newPage();
		await seedTwoVaultDecks(page);
		// The next visit holds the shelf's read: the open deck shows from its boot cache, the next deck is not read yet.
		await page.addInitScript(() => {
			if (sessionStorage.getItem('hold-shelf') === '1') (window as unknown as { __latticeShelfHold?: boolean }).__latticeShelfHold = true;
		});
		await page.evaluate(() => sessionStorage.setItem('hold-shelf', '1'));
		await page.reload();
		await waitForStudioPaint(page);
		await expect.poll(() => page.evaluate(() => (window as unknown as { __latticeShelfHeld?: boolean }).__latticeShelfHeld === true), { timeout: 60_000 }).toBe(true);
		await expect.poll(() => deckEditorText(page)).toContain('keep me');

		// Delete the open deck: the Studio waits for the shelf before showing the next one, so the editor empties.
		await deckSwitcher(page).click();
		await page.locator(`button[aria-label="Delete ${DOOMED.title}"]`).dispatchEvent('click');
		await expectNotice(page, `Deleted “${DOOMED.title}”.`);
		if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
		await expect.poll(() => deckEditorText(page)).toBe('');

		// Undo, and the shelf's read settles in the same task, before the Undo's switch renders.
		await page.evaluate((title) => {
			const w = window as unknown as { __latticeNotices: { message: string; open?: boolean; press?: (l: string) => void }[]; __latticeShelfRelease: () => void };
			const entry = w.__latticeNotices.findLast((n) => n.message === `Deleted “${title}”.`);
			if (!entry?.open) throw new Error('the Undo is no longer on screen');
			entry.press?.('Undo');
			w.__latticeShelfRelease();
		}, DOOMED.title);
		await page.evaluate(() => sessionStorage.removeItem('hold-shelf'));

		// The Undo's switch has rendered: the switcher names the deck the editor holds. On main it named the next deck (the
		// bug). Read the editor only then: a phone redraws its bar during the switch, and `showEditor` waits for the bar's control.
		await expect(deckSwitcher(page), 'the editor holds the restored deck').toContainText(DOOMED.title, { timeout: 30_000 });
		await expect.poll(() => deckEditorText(page)).toContain('keep me');
		await type(page, 'Z');
		// Saved: the boot cache follows the open deck's saves.
		await expect
			.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-boot-src') ?? 'null') as { id?: string; text?: string } | null))
			.toMatchObject({ id: DOOMED.id, text: expect.stringContaining('Z') });

		// What the deck holds, read back on a fresh visit: its own text and the keystroke, none of the next deck's.
		await page.reload();
		await waitForStudioPaint(page);
		await expect.poll(() => deckEditorText(page), { timeout: 60_000 }).toContain('keep me');
		const stored = (await deckEditorText(page)) ?? '';
		expect(stored).toContain('Z');
		expect(stored).not.toContain('the next deck only');
	});
});
