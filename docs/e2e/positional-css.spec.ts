import { currentSlide, expect, gotoStudio, railButtons, setEditorContent, test } from './studio-fixture';

// A slide the deck's CSS picks by its place carries its full-deck place in the Studio's live frame, which renders one
// slide at a time (lib/engine/positional.js, `supplyablePosition`'s `at`/`of`; the plan on #4461, S1). Slide 2 is
// hidden. The rules are in the front matter, which the one-slide render carries. The colors themselves do not show in
// the Studio yet: it does not render a deck's own CSS at all (followups.d/2388-p2-studio-drops-deck-embedded-finish-css.md,
// 2852-p3-studio-export-ignores-deck-style.md, a HARD RULE #22 decision for the owner). What this pins is the half the
// engine owns: the class each slide earns, the same in the live frame as in the whole deck. The colors in every export
// are test/integration/export/positional-css.test.js.
test.describe.configure({ timeout: 120_000 });

const DECK = `---
palette: indaco
style: "section:nth-of-type(3) h2 { color: rgb(220, 0, 0) } section:last-of-type h2 { color: rgb(0, 0, 220) }"
---

## One

---

<!-- @meta{hide} -->

## Two

---

## Three

---

## Four
`;

test('the live frame, one slide at a time, gives each slide the class its place in the deck earns', async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(4);
	const placeClasses = async (k: number) => {
		await railButtons(page).nth(k).click();
		const slide = currentSlide(page).locator('section').first();
		await expect(slide.locator('h2').first()).toHaveText(['One', 'Two', 'Three', 'Four'][k]);
		const cls = (await slide.getAttribute('class')) ?? '';
		return cls.split(/\s+/).filter((c) => c.startsWith('lattice-pos-')).join(' ');
	};
	// The hidden slide counts: "Three" is the third slide as written, "Four" the last.
	expect(await placeClasses(2)).toBe('lattice-pos-n0p3');
	expect(await placeClasses(3)).toBe('lattice-pos-l0p1');
	expect(await placeClasses(0)).toBe('');
});
