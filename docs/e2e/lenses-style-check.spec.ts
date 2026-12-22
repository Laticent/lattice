import { writeFileSync } from 'node:fs';
import { expect, gotoStudio, openLenses, persistedSource, setEditorContent, test, withoutWorkspaceLenses } from './studio-fixture';

// Check styles in the Lenses panel (engineering/decisions/2026-12-11-lente-deck-state-machine.md §12), on the REAL
// browser (HARD RULE #23): the Studio renders the full deck and the view's deck in two hidden frames, compares what a
// reader sees of each kept slide, lists the slides that look different, and Approve records those differences in the
// view's `styles:`. #2053's first case: deck CSS that hides a sentence on the fourth slide, which the view makes second.

// The style block keeps its lines together: a blank line ends a Markdown HTML block, and the rule would not apply.
const DECK = `---
lenses:
  brief: { label: For the board, base: all }
---

<style>
section:nth-of-type(4) p { display: none }
</style>

${['# Board summary\n\nWhere the quarter landed.', '<!-- @meta{lens=-brief} -->\n# Backstage\n\nNot for the board.', '<!-- @meta{lens=-brief} -->\n# Rehearsal\n\nAlso not for the board.', '# Revenue\n\nThe sentence the author keeps hidden.', '# Close\n\nNext steps.'].join('\n\n---\n\n')}
`;
/** The deck as the Studio saved it (`persistedSource` reads the stored JSON string). */
const saved = async (page: Parameters<typeof persistedSource>[0]) => JSON.parse((await persistedSource(page)) || '""') as string;

/** Preview the view, then approve it. */
async function previewAndApprove(page: Parameters<typeof persistedSource>[0]) {
	await page.getByRole('button', { name: /^Preview$/ }).click();
	await page.getByRole('button', { name: /Approve for readers/ }).click();
}

test.beforeEach(async ({ page }) => {
	await withoutWorkspaceLenses(page);
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await openLenses(page);
});

test('Check styles lists the slide that looks different once the others are dropped, and Approve records it', async ({ page }) => {
	await page.getByRole('button', { name: /For the board/ }).click();
	const check = page.locator('[data-lens-style-check]');
	await page.getByRole('button', { name: /^Check styles$/ }).click();
	// The hidden sentence shows in the view: its slide is listed, with what changed.
	await expect(check).toHaveAttribute('data-lens-style-check', 'differences', { timeout: 30_000 });
	await expect(check.getByText(/1 slide looks different once the other slides are dropped/)).toBeVisible();
	await expect(check.getByText(/p: display: none → block/)).toBeVisible();
	await expect(check.getByText(/shows something the full deck hides/)).toBeVisible();
	await check.getByRole('checkbox', { name: /Approve the view with these differences/ }).check();

	await previewAndApprove(page);
	// The view now carries the digest of exactly these differences, beside its approval.
	await expect.poll(() => saved(page), { timeout: 15_000 }).toMatch(/brief: \{[^}]*approved: "sha256v2:[0-9a-f]{64}"[^}]*styles: "styles1:[0-9a-f]{64}"/);
	// The deck as approved, for the cross-check that the CLI's `--lens` accepts the Studio's digest (claim 10 of the PR's
	// plan): run with LENS_STYLE_DECK=<path>, then `lattice <path> out.html --lens brief`.
	if (process.env.LENS_STYLE_DECK) writeFileSync(process.env.LENS_STYLE_DECK, await saved(page));
});

test('the failing arm: a view whose kept slides look the same records no differences', async ({ page }) => {
	// The class fix: the rule names the slide, not its place, so the view finds nothing to record.
	await setEditorContent(page, DECK.replace('section:nth-of-type(4) p', 'section.hushed p').replace('# Revenue', '<!-- @meta{class=hushed} -->\n# Revenue'));
	await page.getByRole('button', { name: /For the board/ }).click();
	await page.getByRole('button', { name: /^Check styles$/ }).click();
	const check = page.locator('[data-lens-style-check]');
	await expect(check).toHaveAttribute('data-lens-style-check', 'none', { timeout: 30_000 });
	await previewAndApprove(page);
	await expect.poll(() => saved(page), { timeout: 15_000 }).toMatch(/brief: \{[^}]*approved: "sha256v2:/);
	expect(await saved(page)).not.toMatch(/styles:/);
});
