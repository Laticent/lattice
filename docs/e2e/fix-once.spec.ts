import { expect, gotoStudio, persistedSource, setEditorContent, test } from './studio-fixture';

// FIX BUTTONS FIRE ONCE (docs/src/lib/fire-once.js, components/ui/fire-once-button.tsx). The owner, 2026-12-12: "we
// should absolutely not allow double tap/click … the button needs to be disabled after touch or click". The toolbar's
// "Fix all issues" is the fix button that stays on screen while its work runs (the fix driver loads, then its passes run),
// so it is the one a second press can reach: it must be disabled from the first press until the run ends, and the double
// press must apply the fixes once. (At phone width it is a drawer row, which closes the drawer when pressed.)
//
// "Was it disabled from the press" is read by an observer in the page, not by polling: it records the attribute the
// moment it is set, AND whether the deck still held its unfixed notes then. The button also turns disabled once nothing is
// left to fix, so only "disabled before the fixes landed" proves the guard (HARD RULE #32: a signal, not a moment).

// Three retired note keys, each autofixable: Fix all rewrites them as one undoable edit.
const DECK = '---\ntitle: Notes\n---\n\n# One\n\n<!-- say: first -->\n\n---\n\n# Two\n\n<!-- say: second -->\n\n---\n\n# Three\n\n<!-- say: third -->\n';

for (const [label, w, h, touch] of [
	['by mouse at 1440', 1440, 900, false],
	// Touch, on WebKit, at an iPad Pro's landscape width: the toolbar keeps the button there (narrower, it moves into More).
	['by touch at 1366 @webkit-phone', 1366, 1024, true],
] as const) {
	test(`Fix all issues is disabled from its first press, and a double press fixes once, ${label}`, async ({ page }) => {
		test.setTimeout(90_000);
		await page.setViewportSize({ width: 1440, height: 900 });
		await gotoStudio(page);
		await setEditorContent(page, DECK);
		await expect.poll(() => persistedSource(page)).toContain('say: third');
		await page.setViewportSize({ width: w, height: h });
		const fixAll = page.getByRole('button', { name: 'Fix all issues', exact: true }).filter({ visible: true }).first();
		await expect(fixAll).toBeEnabled({ timeout: 30_000 });
		await fixAll.evaluate((b) => {
			const w = window as unknown as { __spent: boolean };
			w.__spent = false;
			new MutationObserver(() => {
				const unfixed = document.querySelector('.cm-content')?.textContent?.includes('say:');
				if ((b as HTMLButtonElement).disabled && unfixed) w.__spent = true;
			}).observe(b, { attributes: true, attributeFilter: ['disabled'] });
		});
		// Two presses at the button's place, by the raw device: a locator would wait for the button to be enabled again,
		// which is exactly what the fix stops.
		await fixAll.scrollIntoViewIfNeeded();
		const b = (await fixAll.boundingBox())!;
		const x = b.x + b.width / 2;
		const y = b.y + b.height / 2;
		if (touch) {
			await page.touchscreen.tap(x, y);
			await page.touchscreen.tap(x, y);
		} else {
			await page.mouse.dblclick(x, y);
		}
		// The run ended: every retired key is rewritten.
		await expect.poll(() => persistedSource(page), { timeout: 30_000 }).not.toContain('say:');
		expect(await page.evaluate(() => (window as unknown as { __spent: boolean }).__spent), 'Fix all issues stayed pressable after its first press, until the fixes landed').toBe(true);
		// Fixed once: each note appears once, as one note.
		const src = await persistedSource(page);
		for (const word of ['first', 'second', 'third']) expect(src.split(word).length - 1, `"${word}" appears once`).toBe(1);
	});
}
