import { expect, type Page, test } from '@playwright/test';

// THE HERO WALKTHROUGH'S PROMISES, IN A REAL ENGINE (#3765, #3783).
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
//   3. Reduced motion: a visitor who asks for less motion sees only the resting frame, with no
//      animation at all: the written slide with the assistant's headline, beat 1 marked, no room.
//   4. The three beats land where the marks say: at 9.4 s of the 12 s story the room is up (their
//      screen, yours, the Thursday line) and the third mark is the one lit.
//   5. The H1 reads one sentence per line at 1024, 1440 and 1920 px (home-story plan §16).
// Tagged @webkit-phone @crosswidth: Chromium at desktop width AND WebKit at an iPhone size, the engine that shipped the
// `:has()` selector the pause relies on last.

const ANIMS = (page: Page) =>
	page.evaluate(() => {
		const root = document.querySelector('#wt-hero');
		if (!root) return null;
		return root.getAnimations({ subtree: true }).map((a) => a.playState);
	});

test.describe('hero walkthrough @webkit-phone @crosswidth', () => {
	test('the Pause control stops every animation, and Play resumes them', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.goto('/');
		await page.locator('#wt-hero .wt-win').scrollIntoViewIfNeeded();
		await expect(page.locator('#wt-hero')).not.toHaveClass(/wt-hold/);
		await expect.poll(async () => (await ANIMS(page))?.length ?? 0, { message: 'the sketch animates' }).toBeGreaterThan(10);
		expect(await ANIMS(page)).toContain('running');

		await page.locator('label[for="wt-pause"]').click();
		await expect(page.locator('#wt-pause')).toBeChecked();
		await expect.poll(async () => (await ANIMS(page))?.filter((s) => s !== 'paused'), { message: 'every animation paused' }).toEqual([]);
		await expect(page.locator('#wt-hero .wt-ctl-off')).toBeVisible();

		await page.locator('label[for="wt-pause"]').click();
		await expect(page.locator('#wt-pause')).not.toBeChecked();
		await expect.poll(async () => (await ANIMS(page))?.includes('running'), { message: 'Play resumes' }).toBe(true);
	});

	test('the sketch holds on its first frame until it is on screen, then starts from the beginning', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.goto('/');
		const win = page.locator('#wt-hero .wt-win');
		// The script releases the hold at 60% visible, so skip on the same threshold.
		const inView = await win.evaluate((el) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height >= 0.6; });
		test.skip(inView, 'the sketch is on screen at load at this size; the hold only shows below the fold');
		await expect(page.locator('#wt-hero')).toHaveClass(/wt-hold/);
		expect((await ANIMS(page))?.filter((s) => s !== 'paused')).toEqual([]);
		await win.scrollIntoViewIfNeeded();
		await expect(page.locator('#wt-hero')).not.toHaveClass(/wt-hold/);
		// It starts from the top of the story, not from wherever the clock had got to.
		const t = await page.evaluate(() => document.querySelector('#wt-hero')?.getAnimations({ subtree: true })[0]?.currentTime ?? -1);
		expect(Number(t)).toBeLessThan(2000);
	});

	test('reduced motion shows only the resting frame, with no animation', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/');
		await expect(page.locator('#wt-hero .wt-win')).toBeVisible();
		expect(await ANIMS(page)).toEqual([]);
		// The end of the story: the assistant's headline shows, the first draft's does not.
		// Opacity, not visibility: the two headlines stack in one box and swap by opacity.
		const opacity = (sel: string) => page.locator(`#wt-hero ${sel}`).evaluate((el) => getComputedStyle(el).opacity);
		// Both copies swap: the editor's headline and the slide's (Apply changes the words you wrote).
		const all = (sel: string) => page.locator(`#wt-hero ${sel}`).evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
		expect(await all('.wt-t2')).toEqual(['1', '1']);
		expect(await all('.wt-t1')).toEqual(['0', '0']);
		// At rest the desk shows, not the room, and the scene line is Wednesday's.
		for (const sel of ['.wt-stage', '.wt-you', '.wt-them', '.wt-tag', '.wt-chat', '.wt-ln2']) expect(await opacity(sel), sel).toBe('0');
		expect(await opacity('.wt-ln1')).toBe('1');
		expect(await opacity('.wt-ed')).toBe('1');
		await expect(page.locator('#wt-hero .wt-m1')).toHaveCSS('border-top-color', await accent(page));
		await expect(page.locator('#wt-hero .wt-m3')).not.toHaveCSS('border-top-color', await accent(page));
	});

	test('the room beat lands at 9.4 s, and its mark is the one lit', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.goto('/');
		await page.locator('#wt-hero .wt-win').scrollIntoViewIfNeeded();
		await expect(page.locator('#wt-hero')).not.toHaveClass(/wt-hold/);
		// Freeze every animation at one moment of the story: assert on the frame, never on a wait.
		const at = (ms: number) =>
			page.evaluate((t) => {
				for (const a of document.querySelector('#wt-hero')?.getAnimations({ subtree: true }) ?? []) {
					a.pause();
					a.currentTime = t;
				}
			}, ms);
		const opacity = (sel: string) => page.locator(`#wt-hero ${sel}`).evaluate((el) => Number(getComputedStyle(el).opacity));
		await at(9400);
		for (const sel of ['.wt-stage', '.wt-you', '.wt-them', '.wt-tag', '.wt-ln2']) expect(await opacity(sel), sel).toBe(1);
		for (const sel of ['.wt-ed', '.wt-ln1', '.wt-chat']) expect(await opacity(sel), sel).toBe(0);
		await expect(page.locator('#wt-hero .wt-m3')).toHaveCSS('border-top-color', await accent(page));
		await expect(page.locator('#wt-hero .wt-m1')).not.toHaveCSS('border-top-color', await accent(page));
		// The failing arm's mirror: at 6.0 s it is still the assistant's beat, and the room is down.
		await at(6000);
		expect(await opacity('.wt-stage')).toBe(0);
		expect(await opacity('.wt-chat')).toBe(1);
		await expect(page.locator('#wt-hero .wt-m2')).toHaveCSS('border-top-color', await accent(page));
	});
});

/** The page's accent as a computed color, to compare marks against. */
const accent = (page: Page) =>
	page.evaluate(() => {
		const probe = document.createElement('i');
		probe.style.color = 'var(--accent)';
		document.body.append(probe);
		const c = getComputedStyle(probe).color;
		probe.remove();
		return c;
	});

test.describe('home H1 @crosswidth', () => {
	for (const width of [1024, 1440, 1920]) {
		test(`one sentence per line at ${width} px`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			await page.goto('/');
			await page.evaluate(() => document.fonts.ready);
			const lines = await page.locator('h1 > span.block').evaluateAll((els) =>
				els.map((el) => {
					const lh = Number.parseFloat(getComputedStyle(el).lineHeight);
					return Math.round(el.getBoundingClientRect().height / lh);
				}),
			);
			expect(lines).toEqual([1, 1]);
		});
	}
});
