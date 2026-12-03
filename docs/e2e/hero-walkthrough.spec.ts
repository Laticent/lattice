import { expect, type Page, test } from '@playwright/test';

// THE HERO WALKTHROUGH'S TWO PROMISES, IN A REAL ENGINE (#3765).
//
// The home page's hero is a CSS-only animated sketch of the Studio (HeroWalkthrough.tsx, landing.css
// "Hero walkthrough"). It makes two promises a jsdom test cannot check, because jsdom runs no CSS
// animations:
//   1. Pause: moving content needs a way to stop it (WCAG 2.2.2). The Pause label toggles a hidden
//      checkbox, and every animation in the sketch must then report `paused`; Play resumes them.
//      `getAnimations({subtree})` includes pseudo-elements, which is what caught the tap rings
//      (::after) still pulsing: `:is()` cannot match a pseudo-element, so they need their own rule.
//   2. It holds on its first frame until it is on screen and the fonts are in, then starts from 0
//      (index.astro's script; owner, #3765: "the animation starts before the slide is rendered").
//   3. Reduced motion: a visitor who asks for less motion sees only the finished frame, with no
//      animation at all, and that frame carries the story's end state (the assistant's headline).
// Tagged @webkit-phone @crosswidth: Chromium at desktop width AND WebKit at an iPhone size, the engine that shipped the
// `:has()` selector the pause relies on last.

const ANIMS = (page: Page) =>
	page.evaluate(() => {
		const root = document.querySelector('.wt');
		if (!root) return null;
		return root.getAnimations({ subtree: true }).map((a) => a.playState);
	});

test.describe('hero walkthrough @webkit-phone @crosswidth', () => {
	test('the Pause control stops every animation, and Play resumes them', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.goto('/');
		await page.locator('.wt-win').scrollIntoViewIfNeeded();
		await expect(page.locator('.wt')).not.toHaveClass(/wt-hold/);
		await expect.poll(async () => (await ANIMS(page))?.length ?? 0, { message: 'the sketch animates' }).toBeGreaterThan(10);
		expect(await ANIMS(page)).toContain('running');

		await page.locator('label[for="wt-pause"]').click();
		await expect(page.locator('#wt-pause')).toBeChecked();
		await expect.poll(async () => (await ANIMS(page))?.filter((s) => s !== 'paused'), { message: 'every animation paused' }).toEqual([]);
		await expect(page.locator('.wt-ctl-off')).toBeVisible();

		await page.locator('label[for="wt-pause"]').click();
		await expect(page.locator('#wt-pause')).not.toBeChecked();
		await expect.poll(async () => (await ANIMS(page))?.includes('running'), { message: 'Play resumes' }).toBe(true);
	});

	test('the sketch holds on its first frame until it is on screen, then starts from the beginning', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.goto('/');
		const win = page.locator('.wt-win');
		// The script releases the hold at 60% visible, so skip on the same threshold.
		const inView = await win.evaluate((el) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height >= 0.6; });
		test.skip(inView, 'the sketch is on screen at load at this size; the hold only shows below the fold');
		await expect(page.locator('.wt')).toHaveClass(/wt-hold/);
		expect((await ANIMS(page))?.filter((s) => s !== 'paused')).toEqual([]);
		await win.scrollIntoViewIfNeeded();
		await expect(page.locator('.wt')).not.toHaveClass(/wt-hold/);
		// It starts from the top of the story, not from wherever the clock had got to.
		const t = await page.evaluate(() => document.querySelector('.wt')?.getAnimations({ subtree: true })[0]?.currentTime ?? -1);
		expect(Number(t)).toBeLessThan(2000);
	});

	test('reduced motion shows only the finished frame, with no animation', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/');
		await expect(page.locator('.wt-win')).toBeVisible();
		expect(await ANIMS(page)).toEqual([]);
		// The end of the story: the assistant's headline shows, the first draft's does not.
		// Opacity, not visibility: the two headlines stack in one box and swap by opacity.
		const opacity = (sel: string) => page.locator(sel).evaluate((el) => getComputedStyle(el).opacity);
		expect(await opacity('.wt-t2')).toBe('1');
		expect(await opacity('.wt-t1')).toBe('0');
	});
});
