import { CHROME, expect, expectNotice, gotoStudio, test } from './studio-fixture';

// A Library card's action row must FIT INSIDE ITS CARD at every width.
//
// It did not, in the docked panel, and nothing could see it. The grid was
// `grid-cols-1 sm:grid-cols-2` — a VIEWPORT breakpoint — while the docked Library is a
// ~270px column that is nearly always on a ≥640px screen. So it took two columns of
// 125px, and the four-control row overflowed its box by ~110px: Share and Delete were
// rendered, reported themselves visible, and sat behind the card's edge.
//
// This is the same shape of failure as the deck pill in `studio-header-fit.spec.ts`
// (#1417): the element engineered to absorb the pressure is the one that breaks
// silently, because every overflow oracle in the repo reads the HEADER's `scrollWidth`
// and this is a card in a panel. It is also invisible to jsdom, which has no layout —
// so a real browser measuring real boxes is the only oracle there is (HARD RULE #23).
//
// The row is measured against ITS OWN box rather than screenshotted, because a clipped
// control still paints inside a `overflow-hidden` card and a picture of it looks fine.

const KINDS = ['Probe Theme', '.quarter-callout', 'Boardroom Linen'];


async function retype(page: Parameters<typeof gotoStudio>[0], label: string, text: string) {
	await page.getByRole('textbox', { name: label }).click();
	await page.keyboard.press('ControlOrMeta+a');
	// `insertText`, one input event, as compose-fenced-code.spec.ts seeds an editor. Typed key by key, the CSS opened the
	// editor's completion list mid-word, and under load a save clicked with it open showed no toast (library-reopen.spec.ts
	// at 6 workers); the typing alone also ran past the test's 60 s. The editor still handles the input as an edit.
	await page.keyboard.insertText(text);
}

/** Save one of each versioned kind through the app's own Save, so all three card shapes exist. */
async function seedOneOfEach(page: Parameters<typeof gotoStudio>[0]) {
	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();
	await page.getByRole('textbox', { name: 'Palette name' }).fill('probe-theme');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, /Saved .*Probe Theme/);

	await page.getByRole('button', { name: 'Layout', exact: true }).click();
	await page.getByRole('textbox', { name: 'Layout name' }).fill('quarter-callout');
	await retype(page, 'Layout skeleton', '<!-- @meta{class=quarter-callout} -->\n\n## Revenue is up 24%\n\nGrowth.');
	await retype(page, 'Layout CSS', 'section.quarter-callout { display: grid; }\nsection.quarter-callout h2 { color: var(--accent); }');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, /Saved .*quarter-callout/);

	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	await page.getByRole('textbox', { name: /finish name/i }).fill('Boardroom Linen');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, /Saved "Boardroom Linen"/);

	await page.getByRole('button', { name: /Back to Compose/ }).click();
}

// THE VIEWPORT IS NOT THE WIDTH THAT MATTERS FOR THE DOCKED PANEL, and the first version
// of this spec only checked viewports. The docked Library is a DRAGGABLE column between
// `DOCK.min = 280` and `DOCK.max = 480` (dock-layout.ts; it was 240–420 when the 31px overflow below was measured), so its cards are narrowest at a
// width no viewport size can produce — and that is exactly where the four-control row
// broke: 31px of overflow at the 240px minimum, on all three kinds, invisible to a spec
// that only resized the window. A spec whose stated invariant is "at every width" has to
// visit the narrow end of the thing that actually resizes.
async function dragLibraryTo(page: Parameters<typeof gotoStudio>[0], target: 'min' | 'max'): Promise<number> {
	// The Library is the leftmost docked panel, so its seam is the first handle in the
	// spine. `data-slot="resizable-handle"` is what `components/ui/resizable.tsx` stamps.
	const handle = page.locator('[data-slot="resizable-handle"]').first();
	const box = await handle.boundingBox();
	if (!box) throw new Error('no resize handle — the docked Library is not open');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	// Overshoot deliberately: the panel clamps at its own min/max, so aiming past the
	// stop lands ON the stop without this spec having to know the pixel.
	await page.mouse.move(target === 'min' ? 0 : 3000, box.y + box.height / 2, { steps: 14 });
	await page.mouse.up();
	// Report the width reached, so the test can prove the drag did something. A silent
	// no-op drag would let this spec "pass" at the default width forever.
	return await page.evaluate(() => {
		const el = document.querySelector('[style*="container-type"], .\\[container-type\\:inline-size\\]') as HTMLElement | null;
		return el?.clientWidth ?? -1;
	});
}

test('@smoke every Library card action row fits its card at 1440 / 820 / 390', async ({ page }) => {
	test.slow(); // three widths, three kinds, seeded through the real Save path
	await gotoStudio(page);
	await seedOneOfEach(page);

	for (const width of [1440, 820, 390]) {
		await page.setViewportSize({ width, height: width === 1440 ? 900 : 1000 });
		// Open the Library by whichever route this tier offers — the docked rail at
		// desktop, the ⋯ menu at tablet, the drawer on a phone.
		if (width >= 1100) {
			await page.getByRole('button', { name: CHROME.library }).click();
		} else if (width >= 700) {
			await page.getByRole('button', { name: CHROME.searchOverflow, exact: true }).click();
			await page.getByRole('menuitem', { name: /^Library/ }).click();
		} else {
			await page.getByRole('button', { name: CHROME.moreControls, exact: true }).click();
			await page.getByRole('button', { name: /^Library/ }).click();
		}

		for (const kind of KINDS) {
			// Every card carries a Delete; its parent is the action row.
			const del = page.getByRole('button', { name: `Delete ${kind}` });
			await expect(del, `${kind} should have a card at ${width}px`).toBeVisible();
			const overflow = await del.evaluate((el) => {
				const row = el.parentElement;
				return row ? row.scrollWidth - row.clientWidth : -1;
			});
			expect(overflow, `${kind}'s action row overflows its card by ${overflow}px at ${width}px`).toBeLessThanOrEqual(0);
		}
		await page.keyboard.press('Escape');
	}
});

test('@smoke the docked Library card rows fit at BOTH ends of the panel drag range', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	await seedOneOfEach(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('button', { name: CHROME.library }).click();
	// The pane is drawn a moment after the press; until then the first handle on the page is another pane's.
	await expect(page.getByRole('button', { name: `Delete ${KINDS[0]}` })).toBeVisible();

	const widths: Record<string, number> = {};
	for (const end of ['min', 'max'] as const) {
		widths[end] = await dragLibraryTo(page, end);
		for (const kind of KINDS) {
			const del = page.getByRole('button', { name: `Delete ${kind}` });
			await expect(del, `${kind} should have a card at the ${end} drag width`).toBeVisible();
			const shape = await del.evaluate((el) => {
				const row = el.parentElement;
				return { overflow: row ? row.scrollWidth - row.clientWidth : -1, client: row?.clientWidth ?? -1 };
			});
			expect(
				shape.overflow,
				`${kind}'s action row overflows its card by ${shape.overflow}px at the ${end} drag width (card ${shape.client}px)`,
			).toBeLessThanOrEqual(0);
		}
	}
	// The two ends must actually differ, or the loop above measured one width twice and
	// the "both ends" in this test's name is a lie. `DOCK.min = 280`, `DOCK.max = 480`.
	expect(widths.max - widths.min, `drag range collapsed: min=${widths.min}px max=${widths.max}px`).toBeGreaterThan(100);
	expect(widths.min, `min drag width ${widths.min}px should be near DOCK.min (280)`).toBeLessThan(300);
});

// The Library's delete is one tap with Undo on the toast (design/editorial.md §Studio buttons that commit), so its
// rows have no armed "Sure?" state to overflow or to push a neighbor: the idle measurements above are the whole story.
