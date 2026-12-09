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
		window.dispatchEvent(new Event('lattice:flush-deck'));
		return JSON.parse(localStorage.getItem('lattice-studio-active') || 'null');
	});
	expect(saved?.line, 'the flush saves the caret\'s line').toBe(text);
	expect(saved?.col, `the saved column is the caret on screen (saved ${JSON.stringify(saved)})`).toBe(text.length - 4);
});
