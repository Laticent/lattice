// @critical: present: details and narration
// Present on a phone turned sideways (2026-11-20 owner report, defect 2). Docked chrome above and below the slide left
// it a thumbnail in a 393px-tall landscape box. Now the slide fills the screen and the chrome floats over it, fading a
// few seconds after the last touch; a tap brings it back, and a tap while it shows hides it.
//
// WebKit at the iPhone 15 Pro descriptor, because the bug was reported from an iPhone and the morph keys on a
// touch-pointer media query. This is Playwright's WebKit build, not iOS Safari: the claim it supports is the layout and
// the tap rule, not Safari's own toolbar behavior.
import { expect, gotoStudio, test } from './studio-fixture';

test('@webkit-phone a sideways phone gives Present the whole screen, with chrome that fades and comes back on a tap', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog).toBeVisible();
	// Turn the phone.
	await page.setViewportSize({ width: 852, height: 393 });
	const stage = dialog.locator('[data-present-immersive]');
	await expect(stage).toBeVisible();
	// The turn re-lays the deck out in steps; the stage is held back until the size is still, then shown.
	await expect(dialog).not.toHaveAttribute('data-settling', /.*/);
	await expect(page.locator('[data-present-cover]')).toHaveCSS('opacity', '0');
	// The slide fills the screen: fit by height, less only the 12px frame above and below it that the Studio's own
	// landscape preview keeps (no docked chrome). Docked, it was under half this.
	const frame = dialog.locator('[data-slide-frame]').first();
	await expect.poll(async () => (await frame.boundingBox())?.height ?? 0).toBeGreaterThan(393 - 2 * 12 - 2);
	await page.screenshot({ path: test.info().outputPath('immersive-revealed.png') });
	// The chrome fades on its own…
	const top = dialog.locator('[data-present-chrome="top"]');
	const dock = dialog.locator('[data-present-chrome="dock"] > div').filter({ has: page.getByRole('button', { name: /Play the presentation|Pause/ }) });
	await expect(top).toHaveCSS('opacity', '0', { timeout: 8000 });
	await expect(dock).toHaveCSS('opacity', '0');
	await page.screenshot({ path: test.info().outputPath('immersive-faded.png') });
	// …a tap on the slide brings it back…
	await page.touchscreen.tap(426, 196);
	await expect(top).toHaveCSS('opacity', '1');
	await expect(dock).toHaveCSS('opacity', '1');
	// …and while it shows, the transport works (Play is reachable over the slide).
	await dock.getByRole('button', { name: 'Play the presentation' }).tap();
	await expect(dock.getByRole('button', { name: 'Pause' })).toBeVisible();
	// The captions ride ON the slide as subtitles, inside its frame, sized by the slide: the type is a fixed share of
	// the slide's width, so a bigger slide gets bigger captions (they used to float mid-slide at a fixed 18px).
	const cc = frame.locator('[data-present-cc-over] .fey-cc-band[data-shown="1"]');
	await expect(cc).toBeVisible({ timeout: 15000 });
	// …and it PLAYS: the highlight walks the words with the voice off. It used to sit on word one forever,
	// waiting on a voice that was still being prepared (read-aloud.ts, PREPARE_WAIT_MS).
	await expect.poll(() => cc.evaluate((el) => el.querySelectorAll('.fey-cc-line[data-state="now"] [data-spoken="1"]').length + el.querySelectorAll('.fey-cc-line[data-state="read"]').length), { timeout: 10000 }).toBeGreaterThan(1);
	// The band fades in (#3304 gave the docked band a fixed height and dropped its max-height bloom); wait for it to have
	// its height, not a duration.
	await expect.poll(async () => (await cc.boundingBox())?.height ?? 0).toBeGreaterThan(20);
	// Over the slide the band sizes to its sentence (stage-chrome.js `.fey-cc-over .fey-cc-band`, height:auto): the
	// docked band's fixed 80px, with its overflow hidden, would clip a closed caption that wraps to a second line. The
	// band's content box is the caption's own height (its track, which sizes to the sentence; `.fey-cc` itself stretches
	// to the band, so it cannot tell), within a pixel of rounding.
	await expect
		.poll(() =>
			cc.evaluate((el) => {
				const cs = getComputedStyle(el);
				const inner = el.clientHeight - Number.parseFloat(cs.paddingTop) - Number.parseFloat(cs.paddingBottom);
				return Math.abs(inner - (el.querySelector('.fey-cc-track') as HTMLElement).offsetHeight);
			}),
		)
		.toBeLessThanOrEqual(2);
	// The chrome folds back 2.8 s after the last touch (PresentOverlay `wake`) and the captions drop with it, so on a loaded
	// machine the steps since the Play tap can outlast it: 381 against a dock top of 324 once in a loaded webkit-phone run.
	// So a claim about the chrome "while it shows" first makes sure it shows: one read of the dock's state (its class flips
	// in the same task as the caption lift, before paint) and, when it has folded, a tap on the slide to bring it back (HARD RULE #32).
	const slideCenter = async () => {
		const f = await frame.boundingBox();
		return { x: (f?.x ?? 0) + (f?.width ?? 0) / 2, y: (f?.y ?? 0) + (f?.height ?? 0) / 2 };
	};
	const whileShown = (check: (s: { dockTop: number; ccBottom: number | null }) => string) =>
		expect.poll(async () => {
			const s = await dialog.evaluate((d) => {
				const dock = d.querySelector('[data-present-chrome="dock"]') as HTMLElement;
				const band = d.querySelector('[data-present-cc-over] .fey-cc-band[data-shown="1"]');
				return { shown: dock.classList.contains('pointer-events-auto'), dockTop: dock.getBoundingClientRect().top, ccBottom: band ? band.getBoundingClientRect().bottom : null };
			});
			if (!s.shown) {
				const c = await slideCenter();
				await page.touchscreen.tap(c.x, c.y);
				return 'the chrome had folded; tapped to bring it back';
			}
			return check(s);
		});
	// Lifted clear of the floating controls while they show.
	await whileShown((s) => (s.ccBottom !== null && s.ccBottom <= s.dockTop + 1 ? 'clear' : `caption bottom ${s.ccBottom}, dock top ${s.dockTop}`)).toBe('clear');
	await page.screenshot({ path: test.info().outputPath('immersive-captions-revealed.png') });
	const ratio = async () => {
		const f = await frame.boundingBox();
		const c = await cc.boundingBox();
		const px = await cc.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
		expect(c && f && c.y >= f.y - 1 && c.y + c.height <= f.y + f.height + 1, 'the caption left the slide').toBe(true);
		return px / (f?.width ?? 1);
	};
	const small = await ratio();
	expect(small).toBeGreaterThan(0.02);
	expect(small).toBeLessThan(0.03);
	await page.setViewportSize({ width: 932, height: 430 });
	await expect.poll(ratio).toBeCloseTo(small, 3);
	// A second tap on the slide hides it again at once. The 2.8 s fold timer must not be what hides it, so start from a fresh
	// reveal: let the chrome fold, tap it back (a new timer), then tap again and require it gone well inside that timer.
	const dockShown = () => dialog.evaluate((d) => (d.querySelector('[data-present-chrome="dock"]') as HTMLElement).classList.contains('pointer-events-auto'));
	// Playwright's WebKit leaves focus on the Pause button the Play tap pressed, and a tap that moves focus off the dock
	// wakes the chrome on blur just before the tap is read, so that one tap shows and hides it at once. Measured 5 of 5 on
	// webkit-phone, 0 of 5 on mobile-touch; iOS Safari does not focus a tapped button. Start with focus off the dock.
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
	await expect.poll(dockShown, { timeout: 8000 }).toBe(false);
	const c = await slideCenter();
	await page.touchscreen.tap(c.x, c.y);
	await expect.poll(dockShown, 'a tap on folded chrome brings it back').toBe(true);
	await page.touchscreen.tap(c.x, c.y);
	await expect.poll(dockShown, { message: 'and the next tap hides it at once, not the fold timer', timeout: 1000 }).toBe(false);
	await expect(top).toHaveCSS('opacity', '0');
	await page.screenshot({ path: test.info().outputPath('immersive-captions-faded.png') });
	// Turning back to portrait restores the docked layout.
	await page.setViewportSize({ width: 393, height: 852 });
	await expect(stage).toHaveCount(0);
});
