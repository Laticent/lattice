import sharp from 'sharp';
import { holdEngine } from './engine-glob';
import { expect, test } from './studio-fixture';

// THE SAVED SLIDE (#3644, docs/src/components/studio/saved-slide.ts): a returning author's last slide, painted by the
// shell before any module loads, in the box the live slide will use, and handed off to the live slide without a move.
//
// What only a real browser on the built site can show: the head script runs from the shipped HTML, the copy lands in
// the shell's box where the app's live slide was, its pixels are the slide's, and the shell leaves once the live slide
// covers it. The unit tier (saved-slide.test.ts) owns the record, the trimming and the guards.
//
// The engine is HELD on the reload (engine-glob.ts `holdEngine`, a signal, not a duration), so the shell and its copy
// stay up for exactly as long as the test measures them.

const LIVE = '[aria-label="Live deck preview"] iframe.live';

/** The share of pixel channels that differ by more than a rounding step between two same-size screenshots. */
async function differs(a: Buffer, b: Buffer): Promise<number> {
	const [x, y] = await Promise.all([sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer()]);
	let n = 0;
	for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > 24) n++;
	return n / x.length;
}
const COPY = '#ssr-slidebox iframe.ssr-saved-slide';

/** The live slide's box on screen, as [left, top, width, height]. */
const liveBox = () => {
	const slot = document.querySelector('[aria-label="Live deck preview"] iframe.live')?.parentElement;
	const r = slot?.getBoundingClientRect();
	return r ? [r.left, r.top, r.width, r.height] : null;
};

test.describe('the saved slide @crosswidth @webkit-phone @webkit-tablet @gecko', () => {
	test('paints the last slide in the live box before the engine arrives, then hands over without a move', async ({ page, browserName }) => {
		await page.goto('/studio/');
		await page.locator(LIVE).waitFor({ state: 'visible', timeout: 45_000 });
		// The Studio saves the slide once the preview has been still for a moment (SAVED_SLIDE_QUIET_MS), in idle slices.
		await page.waitForFunction(() => !!localStorage.getItem('lattice-studio-saved-slide'), null, { timeout: 20_000 });
		await page.waitForFunction(() => getComputedStyle(document.querySelector('[aria-label="Live deck preview"] iframe.live')?.parentElement as Element).opacity === '1');
		const before = await page.evaluate(liveBox);
		// What the author saw, inset 2px from the frame's edge (its shadow and rounding are the shell's own).
		const clip = before && { x: Math.ceil(before[0]) + 2, y: Math.ceil(before[1]) + 2, width: Math.floor(before[2]) - 4, height: Math.floor(before[3]) - 4 };
		await page.evaluate(() => document.fonts.ready);
		const seen = await page.screenshot({ clip: clip as { x: number; y: number; width: number; height: number } });
		const heading = await page.locator(LIVE).contentFrame().locator('h1, h2').first().textContent();
		expect(before, 'the live slide has no box').not.toBeNull();
		expect(heading?.trim(), 'the live slide has no heading to compare').toBeTruthy();

		const engine = await holdEngine(page);
		await page.reload({ waitUntil: 'commit' });
		// Faded in over the placeholder once its fonts are ready, while the engine is still held.
		await page.waitForFunction((sel) => {
			const f = document.querySelector(sel) as HTMLIFrameElement | null;
			return !!f && getComputedStyle(f).opacity === '1';
		}, COPY);
		await expect(page.locator(COPY).contentFrame().locator('h1, h2').first()).toHaveText(heading as string);
		const copy = await page.evaluate(() => {
			const r = document.getElementById('ssr-slidebox')?.getBoundingClientRect();
			return r ? [r.left, r.top, r.width, r.height] : null;
		});
		for (let i = 0; i < 4; i++) expect(Math.abs((copy as number[])[i] - (before as number[])[i]), `the copy's box is off the live box on axis ${i}`).toBeLessThanOrEqual(2);
		// And it is what the screen SHOWS once the app has mounted around it, not only where it sits: on a phone the
		// preview pane is its own layer, and a shell under it put the placeholder back over the copy.
		await page.locator('[aria-label="Live deck preview"]').waitFor({ state: 'attached' });
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		// Compared as pixels where a screenshot can be taken while the engine is held: WebKit's screenshot waits on the held
		// page's fonts. Which layer is on top is plain CSS (z-index), not engine behavior, so the Chromium phone width covers it.
		if (browserName !== 'webkit') {
			const shown = await page.screenshot({ clip: clip as { x: number; y: number; width: number; height: number } });
			expect(await differs(seen, shown), 'the screen does not show the saved slide while the engine is held').toBeLessThan(0.02);
		}

		engine.release();
		// The shell, and the copy with it, leaves once the live slide covers it: in one paint, because the two are the
		// same picture. The live slide is then where the copy was.
		await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
		await expect(page.locator(LIVE).contentFrame().locator('h1, h2').first()).toHaveText(heading as string);
		const after = await page.evaluate(liveBox);
		for (let i = 0; i < 4; i++) expect(Math.abs((after as number[])[i] - (copy as number[])[i]), `the live box moved from the copy's on axis ${i}`).toBeLessThanOrEqual(2);
	});

	test('paints nothing for a link that names a deck or slide', async ({ page }) => {
		await page.goto('/studio/');
		await page.locator(LIVE).waitFor({ state: 'visible', timeout: 45_000 });
		await page.waitForFunction(() => !!localStorage.getItem('lattice-studio-saved-slide'), null, { timeout: 20_000 });
		const engine = await holdEngine(page);
		await page.goto('/studio/?deck=welcome', { waitUntil: 'commit' });
		await page.locator('#ssr-slidebox').waitFor({ state: 'attached' });
		await expect(page.locator(COPY)).toHaveCount(0);
		engine.release();
	});
});
