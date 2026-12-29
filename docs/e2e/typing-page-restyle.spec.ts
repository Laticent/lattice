import type { Page } from '@playwright/test';
import { expect, gotoStudio, test, toSourceIfCompose, waitForStudioPaint } from './studio-fixture';

/**
 * A LETTER RESTYLES WHAT IT CHANGED, NOT THE WHOLE STUDIO.
 *
 * #4601 added six CSS rules that hang `:has()` on the page root (`:root:has(…)`). The browser then re-checks the root
 * whenever a node such a rule might match comes or goes, and restyles everything under it. ProseMirror swaps an icon at every
 * letter, so each letter typed in Compose restyled and laid out the whole page: about 120 ms more in Chromium with the CPU
 * slowed 4x. Nothing looked wrong, so no test saw it. On this page a letter restyled 463 elements of 1,172 in Compose and
 * 757 of 820 in Markdown; before #4601 and since the fix, 1 or 2. The ceiling, a tenth of the page, sits clear of both.
 *
 * WHAT THIS COUNTS. Elements, never milliseconds (HARD RULE #32): the most elements of the Studio's own page that one style
 * pass touched for one letter, from Chromium's trace, against all the elements on that page. The slide preview is its own
 * frame and is left out. The count is the same on a slow runner.
 */

/** For each letter of `text`: the elements the largest style pass of the page touched. */
async function restyledPerLetter(page: Page, text: string): Promise<number[]> {
	const browser = page.context().browser();
	if (!browser) throw new Error('no browser to trace');
	const cdp = await page.context().newCDPSession(page);
	const frame = (await cdp.send('Page.getFrameTree')).frameTree.frame.id;
	await browser.startTracing(page, { categories: ['devtools.timeline', 'blink.user_timing'] });
	for (const [i, ch] of [...text].entries()) {
		await page.evaluate((n) => { performance.mark(`letter-${n}`); }, i);
		await page.keyboard.press(ch);
		// Two frames: the one the letter asked for, then the next, so its style pass is in the trace.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	}
	const events: { name: string; ts: number; args?: { elementCount?: number; beginData?: { frame?: string } } }[] = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
	const marks = [...text].map((_, i) => events.find((e) => e.name === `letter-${i}`)?.ts ?? Number.NaN);
	expect(marks.every(Number.isFinite), 'the trace lost a letter').toBe(true);
	const passes = events.filter((e) => e.name === 'UpdateLayoutTree' && e.args?.beginData?.frame === frame);
	return marks.map((from, i) => Math.max(0, ...passes.filter((e) => e.ts >= from && e.ts < (marks[i + 1] ?? Number.POSITIVE_INFINITY)).map((e) => e.args?.elementCount ?? 0)));
}

for (const editor of ['Compose', 'Markdown'] as const) {
	test(`typing in ${editor}: a letter never restyles the whole page @smoke`, async ({ page }) => {
		await gotoStudio(page);
		await waitForStudioPaint(page);
		// Typing for the rest of the visit is what this is about, so the page's own stand-in must have left.
		await expect(page.locator('#studio-ssr-shell')).toHaveCount(0);
		if (editor === 'Markdown') {
			await toSourceIfCompose(page);
			await page.getByLabel('Deck source').click();
		} else {
			await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
			await page.locator('.cs-host .ProseMirror p').first().click();
		}
		await restyledPerLetter(page, 'warm');
		const all = await page.evaluate(() => document.querySelectorAll('*').length);
		const touched = await restyledPerLetter(page, 'letters');
		expect(touched.some((n) => n > 0), 'the trace counted no style pass at all').toBe(true);
		const rules = await page.evaluate(() => [...document.styleSheets].flatMap((s) => [...s.cssRules]).map((r) => (r as CSSStyleRule).selectorText ?? '').filter((s) => /(?:^|[\s,])(?::root|html|body)\S*:has\(/.test(s)));
		expect(Math.max(...touched), `elements restyled per letter, of ${all} on the page: ${touched.join(', ')}. Rules with :has() on the page root: ${rules.join(' | ') || 'none'}`).toBeLessThan(all / 10);
	});
}
