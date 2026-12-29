import { expect, test } from './studio-fixture';
import { openSearchBeforeLint, searchField } from './studio-search-setup';

// A ROW THAT STARTS TO APPLY WHILE THE PALETTE IS OPEN APPEARS IN IT (engineering/decisions/2026-11-03-security-findings-spine.md §The command palette's late row).
// The Studio lists a command only while it applies (studio-commands.ts), so a row can arrive after the palette opened:
// "Fix all issues" joins once lint has counted a fixable issue. Before the fix an open palette filtered to "Fix all"
// never showed it, even after the search was typed again; only closing and reopening did. The cause was cmdk's value
// fallback (CommandPalette.tsx, above `list`).
//
// NO RACE (HARD RULE #32). The row's arrival is the TEST's doing, not lint's speed: the lint core (`esm/lint.js`, which
// the editor's first lint pass imports) is held at the network until the palette is open and filtered, so the row
// cannot exist before that point on any machine, and the release is the one event that makes it apply.

test('@crosswidth @webkit-phone @webkit-tablet @gecko an open palette shows a row that starts to apply while it is open', async ({ page }) => {
	test.setTimeout(120_000);
	const { release, held } = await openSearchBeforeLint(page);
	const search = searchField(page);
	const row = page.getByRole('option', { name: 'Fix all issues' });
	// The palette is filtered and lint has not counted anything: the lint core has not been served.
	await expect(page.getByRole('option', { name: 'How do I fix every issue at once?' })).toBeVisible();
	await expect(row).toHaveCount(0);
	release();
	await expect(row).toBeVisible({ timeout: 30_000 });
	await expect(search, 'the palette never closed').toBeVisible();
	await expect(search).toHaveValue('Fix all');
	expect(held(), 'the lint core went through the hold').toBeGreaterThan(0);
});
