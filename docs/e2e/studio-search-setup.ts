import type { Page } from '@playwright/test';
import { motionSettled } from './barriers';
import { gotoStudio, typeDeck } from './studio-fixture';

// The Studio's ⌘K search, open on a query, over a deck this file sets.

export const searchField = (page: Page) => page.getByPlaceholder('Search or run a command…');

/** Open the Studio on `deck`, then the search on `query`. */
export async function openSearchOn(page: Page, deck: string, query: string): Promise<void> {
	await gotoStudio(page);
	await typeDeck(page, deck);
	await page.keyboard.press('ControlOrMeta+k');
	await searchField(page).fill(query);
	// On a phone the search is a sheet that slides in. A press made before it stops is released beside the row.
	await motionSettled(page, '[role="dialog"]');
}

// An inline card title (`- **Title.** body`, HARD RULE #5): lint-core's card rule carries a machine fix, and nothing
// else counts it. Before lint-core answers, "Fix all" falls back to the Studio's unknown-component count
// (StudioShell `fixableIssues`), so a near-miss name like `kpii` would add the row without lint and prove nothing.
const FIXABLE = '---\npalette: indaco\n---\n\n# Title\n\n---\n\n<!-- @meta{layout=cards-grid} -->\n\n## Bets\n\n- **Bet one.** body\n- **Bet two.** body\n';

/** The search open on "Fix all", with "Fix all issues" still to come: it applies once lint has counted an issue, and the
 *  lint core (`esm/lint.js`) is held at the network until `release`. `held`: how often it was asked for. */
export async function openSearchBeforeLint(page: Page): Promise<{ release: () => void; held: () => number }> {
	let release!: () => void;
	const released = new Promise<void>((r) => {
		release = r;
	});
	let held = 0;
	await page.route('**/esm/lint.js', async (route) => {
		held++;
		await released;
		await route.continue();
	});
	await openSearchOn(page, FIXABLE, 'Fix all');
	return { release, held: () => held };
}
