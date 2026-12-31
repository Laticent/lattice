// @critical: type and keep the text
import { expect, gotoStudio, test } from './studio-fixture';

// A reload saves the caret's line and column on the way out (StudioShell `flushActiveDeck`, on pagehide) and puts the caret
// back there. ProseMirror takes in a caret the browser moved (an arrow key, a tap) on a short delay, so a save that read
// only its state stored the column from before the move: studio-pane-sync's reload test, 1 run in 25 under load on
// webkit-tablet, came back at the heading click's column. ComposeView `caretColumn` reads the page's own caret first.
//
// FORCED ORDER, so this fails on the old code every time, not under load only: move the page's caret and fire the
// leave-flush in the SAME task, before ProseMirror can have read the move.
test('@gecko @webkit-tablet leaving the page saves the Compose caret that is on screen, not the one ProseMirror last read', async ({ page }) => {
	await gotoStudio(page);
	const compose = page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first();
	if (await compose.isVisible()) await compose.click();
	const heading = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').nth(2).locator('h1, h2').first();
	await expect(heading).toBeVisible();
	const text = ((await heading.textContent()) ?? '').trim();
	await heading.click();
	const saved = await heading.evaluate((node) => {
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
		let last: Text | null = null;
		for (let t = walker.nextNode(); t; t = walker.nextNode()) if ((t as Text).data.trim()) last = t as Text;
		if (!last) return null;
		const r = document.createRange();
		r.setStart(last, Math.max(0, last.data.length - 4));
		r.collapse(true);
		const sel = getSelection();
		sel?.removeAllRanges();
		sel?.addRange(r);
		window.dispatchEvent(new Event('feybon:flush-deck'));
		return JSON.parse(localStorage.getItem('feybon-studio-active') || 'null');
	});
	expect(saved?.line, 'the flush saves the caret\'s line').toBe(text);
	expect(saved?.col, `the saved column is the caret on screen (saved ${JSON.stringify(saved)})`).toBe(text.length - 4);
});

// THE OTHER SIDE (the checker on #4008): when Compose does NOT have focus, ProseMirror does not write its selection to the
// page, so the page's caret can be stale and must not win. A phone: caret in slide 3's heading, then Preview, Next
// slide, Compose. Compose comes back unfocused, with its caret (and the drawn caret) at the start of slide 4, while the
// page's caret still sits in slide 3's heading. Leaving must save slide 4's line from its start, not slide 3's column.
test('@webkit-phone an unfocused Compose saves its own caret on leaving, not a stale one on the page', async ({ page }) => {
	await gotoStudio(page);
	const compose = page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first();
	await compose.click();
	const heading = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').nth(2).locator('h1, h2').first();
	await expect(heading).toBeVisible();
	const headingText = ((await heading.textContent()) ?? '').trim();
	await heading.click();
	// The tap puts the page's caret in the heading, past its start.
	await expect.poll(() => page.evaluate(() => (getSelection()?.anchorOffset ?? 0) > 0 && !!getSelection()?.anchorNode?.parentElement?.closest('h1, h2'))).toBe(true);
	await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await page.getByRole('button', { name: 'Next slide' }).first().click();
	await compose.click();
	// Compose is back, unfocused, with its caret line on slide 4 (the drawn caret's line is marked `.cs-active-line`).
	const active = page.locator('#studio-pane-editor .cs-slide').nth(3).locator('.cs-active-line');
	await expect(active).toHaveCount(1);
	const line = ((await active.textContent()) ?? '').trim();
	const saved = await page.evaluate(() => {
		const stale = getSelection()?.anchorNode?.parentElement?.closest('h1, h2')?.textContent?.trim() ?? '';
		window.dispatchEvent(new Event('feybon:flush-deck'));
		return { stale, active: document.activeElement?.closest('.ProseMirror') ? 'compose' : '', ...JSON.parse(localStorage.getItem('feybon-studio-active') || 'null') };
	});
	expect(saved.active, 'Compose came back without focus').toBe('');
	expect(saved.stale, "the page's caret is still in slide 3's heading: the stale caret this test is about").toBe(headingText);
	expect(saved.slideIndex).toBe(3);
	expect(saved.line, "the saved line is Compose's own caret line").toBe(line);
	expect(saved.col ?? 0, `no column from the page's stale caret (page caret in "${saved.stale}")`).toBe(0);
});
