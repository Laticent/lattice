import { motionSettled } from './barriers';
import { CHROME, expect, gotoStudio, openDeckSettingsAt, openSection, persistedSource, setEditorContent, test, waitForStudioPaint } from './studio-fixture';

// A Settings picker's open list stays on the screen at phone width, and a tap outside it closes it.
//
// Radix places an item-aligned list from the TRIGGER's width, so a list whose longest row is
// wider than the trigger (`Auto — Component's own` in a 176px trigger) ran to 395px on a 393px
// screen. `useInScreen` in ui/select.tsx slides it back inside Radix's own 10px margin. The
// outside tap is the tap-away layer (ui/tap-away.tsx), which WebKit needs because it delivers
// no event at all for a tap on a `pointer-events: none` body.

for (const tag of ['@mobile', '@webkit-phone']) {
	test(`settings: a wide picker list stays on the screen, and an outside tap closes it ${tag}`, async ({ page }) => {
		await gotoStudio(page);
		await page.getByRole('button', { name: CHROME.deckSettingsAt.mobileButton, exact: true }).first().click();
		await openSection(page, CHROME.deckTab.look);
		const trigger = page.getByRole('combobox', { name: 'Tag color' }).filter({ visible: true }).first();
		await trigger.scrollIntoViewIfNeeded();
		await trigger.click();
		const list = page.locator('[data-slot=select-content]');
		await expect(list).toBeVisible();
		const { left, right, vw } = await list.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { left: r.left, right: r.right, vw: window.innerWidth };
		});
		expect(left).toBeGreaterThanOrEqual(10);
		expect(right).toBeLessThanOrEqual(vw - 10);
		// A tap on the row's own label, outside the list, closes it and opens nothing else.
		await page.getByText('How card tags are filled.').first().click({ force: true });
		await expect(page.getByRole('listbox')).toHaveCount(0);
	});
}

// A list's rows hold still when a scroll brings its last rows into view (flaky shape F10, engineering/decisions/
// 2026-11-06-flaky-tests.md). Radix lays an item-aligned list out from its BOTTOM edge, and drew its scroll arrows in
// the flow: the frame after a scroll reached the end, the down arrow unmounted and every row dropped 24px, under a
// pointer already on its way to one. On Gecko, `stroke-options.spec.ts` lost its click on "Stroke" (the twelfth of
// thirteen stamp shapes) that way: the press and the release landed on different rows and nothing was chosen. The
// arrows now sit over the list (ui/select.tsx), so their coming and going moves no row. Counted in frames, not time.
const STAMP_DECK = '---\nmarp: true\npalette: indaco\n---\n\n# Stamps\n\n---\n\n<!-- @meta{class=draft} -->\n\n## A slide\n\nBody\n';

for (const [label, width, height] of [
	['desktop', 1440, 900],
	['mobile', 390, 844],
] as const) {
	test(`@crosswidth @webkit-tablet @gecko settings: a list's rows hold still when a scroll reaches its end, at ${label} (${width}px)`, async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await gotoStudio(page);
		await waitForStudioPaint(page);
		await setEditorContent(page, STAMP_DECK);
		await page.setViewportSize({ width, height });
		await openDeckSettingsAt(page, width);
		await openSection(page, CHROME.deckTab.accent);
		await page.getByRole('combobox', { name: 'Choose stamp shape' }).click();
		await expect(page.getByRole('option', { name: 'Stroke', exact: true })).toBeAttached();
		// The list zooms in as it opens, and the phone's settings sheet slides up: both done before a row is measured.
		await motionSettled(page, '[data-slot=select-content], [role=dialog]');
		// Scroll the last-but-one row to the list's middle inside a frame, as Playwright's own click does, then read its top
		// on each of the next 30 frames. Radix turns that scroll into growth (the list opens to its full height), which ends
		// the overflow: the down arrow goes on the next frame. A `nearest` scroll grows it less and keeps the arrow.
		const tops = await page.evaluate(
			() =>
				new Promise<number[]>((resolve) => {
					const row = [...document.querySelectorAll('[role=option]')].find((e) => e.textContent?.trim() === 'Stroke') as HTMLElement;
					const seen: number[] = [];
					const tick = () => {
						seen.push(Math.round(row.getBoundingClientRect().top * 10) / 10);
						if (seen.length < 30) requestAnimationFrame(tick);
						else resolve(seen);
					};
					requestAnimationFrame(() => {
						row.scrollIntoView({ block: 'center' });
						requestAnimationFrame(tick);
					});
				}),
		);
		// Within a pixel, as `watchStillness` counts a move.
		expect(Math.max(...tops) - Math.min(...tops), `the row's top on each frame after the scroll: ${tops.join(', ')}`).toBeLessThanOrEqual(1);
		// And a click there chooses it.
		await page.getByRole('option', { name: 'Stroke', exact: true }).click();
		await expect.poll(async () => JSON.parse((await persistedSource(page)) || '""') as string).toContain('stamp-shape: stroke');
	});
}
