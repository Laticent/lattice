import { readFileSync } from 'node:fs';
import { expect, gotoStudio, isPhone, openLenses, openStudioMenu, test, typeDeck } from './studio-fixture';

// A reader view that COMPOSES (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4), on the real browser
// (HARD RULE #23). The jsdom tier (LensesPanel.test.tsx, test/unit/core/lente-compose.test.js) proves the resolver, the
// cut and the panel's states; this drives the surface an author uses: Preview draws the file a reader gets, the
// composed slide included (§4.3), read-only, and Approve then ships that file.

// The demo deck, approved: Cover, a composed "Revenue grew; month-6 retention is the risk.", then The ask.
const DEMO = readFileSync(new URL('../../examples/lens-compose.md', import.meta.url), 'utf8');

/** The Recap row's header in the Reader views panel (the preview header's view picker also names Recap). */
const recapRow = (page: import('@playwright/test').Page) => page.getByRole('button', { name: /^Recap \d+ slides?/ });

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		window.localStorage.setItem('lattice-studio-settings', JSON.stringify({ lensDefaults: false }));
	});
	await gotoStudio(page);
	await typeDeck(page, DEMO);
	await openReaderViews(page);
});

/** Reader views: the activity-bar toggle where the panel docks, else the ☰ menu (a tablet's menu item, a phone's drawer row). */
async function openReaderViews(page: import('@playwright/test').Page) {
	const toggle = page.getByRole('button', { name: 'Toggle Reader views' });
	if (!isPhone(page) && (await toggle.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false))) return openLenses(page);
	await openStudioMenu(page);
	await page.getByRole(isPhone(page) ? 'button' : 'menuitem', { name: /Reader views/ }).first().click();
	await expect(page.getByRole('button', { name: /Add a reader view/ })).toBeVisible();
}

test('@crosswidth @visual Preview on a view that composes draws the reader file, composed slide included, read-only', async ({ page }) => {
	await recapRow(page).click();
	await expect(page.getByText(/Makes 1 slide for readers/)).toBeVisible();
	await page.getByRole('button', { name: /^Preview$/ }).click();

	const band = page.getByRole('region', { name: "The reader's file" });
	await expect(band).toBeVisible();
	// Where Reader views is a sheet (tablet, phone) the file opens as a dialog above it, so it is never under the sheet.
	await expect(band.getByRole('button', { name: 'Next slide' })).toBeEnabled();
	await expect(band).toContainText('Recap: the file a reader gets');
	await expect(band.getByText('1 / 3')).toBeVisible();
	// Page to the composed slide and see it drawn: its title, and a pane from each source slide.
	await band.getByRole('button', { name: 'Next slide' }).click();
	await expect(band.getByText('2 / 3')).toBeVisible();
	const frame = page.locator('[data-lens-file] iframe').first().contentFrame();
	await expect(frame.getByText('Revenue grew; month-6 retention is the risk.')).toBeVisible();
	await expect(frame.getByText('Revenue by line')).toBeVisible();
	await expect(frame.getByText('Retention by month')).toBeVisible();
	// The panes it did not take stay home.
	await expect(frame.getByText('Margin')).toHaveCount(0);

	// Esc closes it, and nothing was written.
	await page.keyboard.press('Escape');
	await expect(band).toBeHidden();
});

test('an edit to a source pane drifts the view, and the reader file closes', async ({ page }) => {
	await recapRow(page).click();
	await expect(recapRow(page)).toContainText(/Approved/);
	await page.getByRole('button', { name: /^Preview$/ }).click();
	await expect(page.getByRole('region', { name: "The reader's file" })).toBeVisible();
	await typeDeck(page, DEMO.replace('Cloud: $41M, up 38%', 'Cloud: $42M, up 40%'));
	await expect(page.getByRole('region', { name: "The reader's file" })).toBeHidden();
	await expect(recapRow(page)).toContainText(/Edited/);
});
