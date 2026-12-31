// @critical: present
import { expect, gotoStudio, slideCount, test } from './studio-fixture';

// The Present overlay: enter, navigate, switch reader lens, open the slide
// overview, and exit on Escape. The slide total is read from the seed deck so the
// counter assertions don't hard-code its size.

let total = 0;

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
	total = await slideCount(page);
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible();
});

test('present navigates through slides and exits on Escape @journey-9', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog.getByText(`1 / ${total}`, { exact: true })).toBeVisible();

	// Scope to the overlay — the main preview also has a "Next slide" button.
	await dialog.getByRole('button', { name: 'Next slide' }).click();
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();

	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

// A render of Present that lands WHILE a key is still being delivered must not lose that key. The overlay used to
// re-subscribe its window keydown listener whenever the handler's deps changed, and a listener earlier on the window
// (the shell's own) can set state that React renders in the microtask right after it returns: the swap then happens in
// the middle of the window's listener list, the old listener is skipped as removed and the new one is not on the list,
// so the Escape did nothing and Present stayed open over the Studio (studio-warm-offline.spec.ts, 5 of 130 runs under load).
// This stages the same order on purpose: a listener registered before Present's turns the Escape into a `g`, which
// opens the overview (an input of Present's key handler) mid-dispatch. The Escape behind it has to reach Present, which
// closes the overview with it.
test('an Escape still reaches Present when a render re-wires its keys mid-delivery', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await page.evaluate(() => {
		const w = window as unknown as { __sawOverview?: boolean };
		w.__sawOverview = false;
		new MutationObserver(() => {
			if (document.querySelector('[role="dialog"][aria-label="Slide overview"]')) w.__sawOverview = true;
		}).observe(document.body, { childList: true, subtree: true });
		let armed = true;
		window.addEventListener('keydown', (e) => {
			if (!armed || e.key !== 'Escape') return;
			armed = false;
			queueMicrotask(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' })));
		});
	});
	// Re-opening subscribes Present's listener again, after the one above.
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	await expect(dialog.getByText(`1 / ${total}`, { exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	// The `g` opened the overview inside the Escape's delivery; the Escape then closed it.
	await expect.poll(() => page.evaluate(() => (window as unknown as { __sawOverview?: boolean }).__sawOverview)).toBe(true);
	await expect(page.getByRole('dialog', { name: 'Slide overview' })).toBeHidden();
	await expect(dialog).toBeVisible();
	// And the next Escape leaves Present.
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

test('an untagged deck has no reader-view switcher in Present (heuristics retired)', async ({ page }) => {
	// The old author-blind exec/onepager heuristics are retired: a deck with no `lenses:` registry has
	// nothing to switch to, so Present shows a static "Full deck" label — not a dropdown. (Building +
	// approving a reader view, then switching to it in Present, is covered by lenses.spec — which also
	// carries the z-order regression guard for the picker-behind-the-overlay bug.)
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog.getByText('Full deck')).toBeVisible();
	await expect(dialog.getByRole('button', { name: 'Reader view' })).toHaveCount(0);
	await expect(dialog.getByText(`1 / ${total}`, { exact: true })).toBeVisible(); // full deck, not trimmed
});

test('the presented slide card stays a 16:9 box inside its row (#1227) @webkit-tablet', async ({ page }) => {
	// The measured geometry oracle for the slide box: 16:9, clear of the header, inside
	// the row — the outcome that must hold on every engine.
	//
	// The `@webkit-tablet` tag is what makes this a GUARD rather than a formality. #1227 is
	// an engine divergence, and re-measuring the reverted fix showed it needs wide AND short:
	// WebKit at 1180x703 fails all three assertions below (ratio 1.685, covers the header,
	// +16px past the row) while WebKit at 1440x900 / 820x1180 / 390x844 — and Chromium at
	// every viewport — passes. So ONLY the `webkit-tablet` project (playwright.config.ts) can
	// catch a reintroduction; `desktop` deliberately doesn't run this (its `grepInvert`
	// excludes every `@webkit*` spec), because a Chromium pass here proves nothing about the
	// defect. The class-level invariant is gated separately and PR-side in
	// studio.present-layout.test.tsx, since this whole tier is nightly.
	const box = await page.evaluate(() => {
		const host = document.querySelector('[aria-label="Presented slide"]');
		// The card is the slide frame (docs/src/lib/slide-frame.ts). It carried `.aspect-video` until
		// #2648 (2026-10-12) moved it to `data-slide-frame`, and this lookup returned null from then on.
		const card = host?.closest('[data-slide-frame]');
		const row = card?.parentElement?.parentElement;
		const header = document.querySelector('[role="dialog"][aria-label="Present"]')?.firstElementChild;
		if (!card || !row || !header) return null;
		const c = card.getBoundingClientRect();
		const sizer = card.parentElement as HTMLElement;
		const s = sizer.getBoundingClientRect();
		return {
			ratio: c.width / c.height,
			coversHeader: c.top < header.getBoundingClientRect().bottom - 0.5,
			overflowsRow: c.height - row.getBoundingClientRect().height,
			// How much of the sizer each axis uses. A 16:9 card in a non-16:9 box is
			// bound by exactly ONE axis and leaves slack in the other, so the binding
			// axis must come out at ~1.
			fillW: c.width / s.width,
			fillH: c.height / s.height,
		};
	});
	expect(box).not.toBeNull();
	expect(box?.ratio).toBeCloseTo(16 / 9, 2);
	expect(box?.coversHeader).toBe(false);
	expect(box?.overflowsRow).toBeLessThanOrEqual(0);
	// …and it FILLS the box it is given (#1282). The ratio assertions above all pass on a
	// card that is correctly-shaped but needlessly small — which is the exact state Present
	// shipped in before #1282, when the card was width-bound only and left the band above it
	// empty. `min(100cqw, 100cqh*16/9)` means the binding axis saturates the container, so
	// whichever one binds must measure ~100%. Without this, a reintroduced cap goes green.
	expect(Math.max(box?.fillW ?? 0, box?.fillH ?? 0)).toBeGreaterThan(0.99);
});

test('the slide overview opens with the G key and lists every slide', async ({ page }) => {
	await page.keyboard.press('g');
	const overview = page.getByRole('dialog', { name: 'Slide overview' });
	await expect(overview).toBeVisible();
	await expect(overview.getByRole('button', { name: /^Slide \d+$/ })).toHaveCount(total);

	await page.getByRole('button', { name: 'Close slide overview' }).click();
	await expect(overview).toBeHidden();
});

// ── Zoom on the delivery surface (#pinch-zoom) ───────────────────────────────
// Present shared the shell's defect exactly: `touches[0]` measured against
// `changedTouches[0]` with no finger count, so a pinch cleared the 45px swipe
// threshold and turned the slide — in front of the room, mid-talk. Tagged @parity
// so it runs at all three widths in both pointer states.
// Contract: engineering/decisions/2026-08-10-preview-pinch-zoom.md.

const presentZoomBadge = (page: import('@playwright/test').Page) => page.getByRole('button', { name: /Reset zoom to fit/ });

test('@parity a pinch in Present zooms the slide instead of turning it', async ({ page }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	const dialog = page.getByRole('dialog', { name: 'Present' });
	// Start mid-deck: a misfired `prev` on slide 1 clamps and is indistinguishable
	// from a gesture correctly ignored.
	await page.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();

	const box = await page.locator('[aria-label="Presented slide"]').first().boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	const cdp = await page.context().newCDPSession(page);
	const cy = box.y + box.height / 2;
	const cx = box.x + box.width / 2;
	const pt = (x: number) => ({ x, y: cy, radiusX: 12, radiusY: 12, force: 1 });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(cx - 20), pt(cx + 20)] });
	for (let i = 1; i <= 6; i++) {
		const half = 20 + (90 * i) / 6;
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(cx - half), pt(cx + half)] });
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

	await expect(presentZoomBadge(page)).toBeVisible();
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
});

test('@parity a trackpad pinch in Present zooms; the badge returns it to fit', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await page.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
	const box = await page.locator('[aria-label="Presented slide"]').first().boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	const cdp = await page.context().newCDPSession(page);
	// modifiers bitmask: Alt=1, Ctrl=2, Meta=4, Shift=8.
	await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x + box.width / 2, y: box.y + box.height / 2, deltaX: 0, deltaY: -240, modifiers: 2 });
	await expect(presentZoomBadge(page)).toBeVisible();
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
	await presentZoomBadge(page).click();
	await expect(presentZoomBadge(page)).toHaveCount(0);
});

test('@parity leaving a slide in Present drops the zoom with it', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	const box = await page.locator('[aria-label="Presented slide"]').first().boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x + box.width / 2, y: box.y + box.height / 2, deltaX: 0, deltaY: -240, modifiers: 2 });
	await expect(presentZoomBadge(page)).toBeVisible();
	await page.keyboard.press('ArrowRight');
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
	await expect(presentZoomBadge(page)).toHaveCount(0);
});

// Present's swipe and wheel NAVIGATION moved out of React props and into the zoom
// controller. Nothing asserted it still worked there — so a later change to the
// backdrop, the effect order, or that module could have killed wheel and swipe nav
// in Present with every gate green. That is #1294's failure mode with a longer
// causal chain, and these two cells are the guard against it.

test('@parity a plain wheel still turns the deck in Present', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog.getByText(`1 / ${total}`, { exact: true })).toBeVisible();
	const box = await page.locator('[aria-label="Presented slide"]').first().boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 260);
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
});

test('@parity a one-finger swipe still turns the deck in Present', async ({ page }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog.getByText(`1 / ${total}`, { exact: true })).toBeVisible();
	const box = await page.locator('[aria-label="Presented slide"]').first().boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	const cdp = await page.context().newCDPSession(page);
	const y = box.y + box.height / 2;
	const from = box.x + box.width * 0.7;
	const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
		cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 12, radiusY: 12, force: 1 }] });
	await send('touchStart', from);
	for (let i = 1; i <= 5; i++) await send('touchMove', from - (200 * i) / 5);
	await send('touchEnd', from - 200);
	await expect(dialog.getByText(`2 / ${total}`, { exact: true })).toBeVisible();
});

// ── Full screen ──────────────────────────────────────────────────────────────
//
// Driven on the REAL browser, because every interesting part of the Fullscreen
// API is browser behavior we do not control: whether the request is granted at
// all, what the document reports afterwards, and — the one that motivated the
// guard — who gets the Escape that leaves it. A jsdom test can only assert that
// we called the method (studio.present-fullscreen.test.tsx does exactly that);
// only this one can show the screen actually changed hands.

test('@gecko full screen is offered, granted, and driven from the button', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	const btn = dialog.getByRole('button', { name: 'Fullscreen' });
	await expect(btn).toBeVisible();
	await expect(btn).toHaveAttribute('aria-pressed', 'false');

	await btn.click();
	// The ROOT element, not the dialog — the overlay already covers the viewport, and
	// the root is exempt from the UA rules that restyle a non-root fullscreen element.
	await expect
		.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement))
		.toBe(true);
	const leave = dialog.getByRole('button', { name: 'Fullscreen' });
	await expect(leave).toHaveAttribute('aria-pressed', 'true');

	await leave.click();
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
	await expect(dialog.getByRole('button', { name: 'Fullscreen' })).toHaveAttribute('aria-pressed', 'false');
});

// FULL SCREEN IS IMMERSIVE (owner, 2026-12-05). The sideways phone's bargain, on a desktop: the slide meets the
// display's edges, the chrome floats over it and fades, and the MOUSE brings it back by moving, the way a video player
// does. A click on the slide must not hide what that move just showed (that is the touch rule, and a mouse is not a tap).
test('@gecko full screen gives the slide the display, with chrome that fades and a mouse move brings back', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await dialog.getByRole('button', { name: 'Fullscreen' }).click();
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
	await expect(dialog.locator('[data-present-immersive]')).toBeVisible();
	// EDGE TO EDGE on the axis that binds: on a window wider than 16:9 the slide meets the top
	// and bottom of the display. Docked, it lost about a third of the height to the bars above and below.
	// Measured against the page's own window, read live: Firefox resizes it on entering full screen, so the viewport
	// Playwright set is not the display the slide is fitted to.
	const frame = dialog.locator('[data-slide-frame]').first();
	await expect
		.poll(() => frame.evaluate((el) => { const r = el.getBoundingClientRect(); return Math.min(innerHeight - r.height, innerWidth - r.width); }))
		.toBeLessThanOrEqual(1);
	const vp = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
	const top = dialog.locator('[data-present-chrome="top"]');
	// The chrome fades on its own, and the pointer with it.
	await expect(top).toHaveCSS('opacity', '0', { timeout: 8000 });
	await expect(dialog.locator('[data-present-immersive]')).toHaveCSS('cursor', 'none');
	// A CLICKER ADVANCES WITHOUT A FLASH: a key that only turns the deck leaves the chrome away, so the room never sees
	// the controls over the slide. Read in the same frame the slide moves, since a wake would show it at once.
	const count = dialog.locator('[data-present-chrome="dock"]').getByText(/^\d+ \/ \d+$/).first();
	const before = await count.textContent();
	await page.keyboard.press('PageDown');
	await expect(count).not.toHaveText(before ?? '');
	// ONE read, not a retrying `toHaveCSS`: a wake would show the chrome for 2.8 s and then fade it again, and a retrying
	// assertion waits that out and passes. The slide moved in the same render a wake would land in, so read it now.
	expect(await top.evaluate((el) => el.className.includes('opacity-0')), 'a key advance brought the chrome back over the slide').toBe(true);
	expect(await dialog.locator('[data-present-immersive]').evaluate((el) => getComputedStyle(el).cursor)).toBe('none');
	// …and the same for a wheel flick (the parity contract's mouse verb), with the pointer held still.
	const afterKey = await count.textContent();
	await page.mouse.wheel(0, 120);
	await expect(count).not.toHaveText(afterKey ?? '');
	expect(await top.evaluate((el) => el.className.includes('opacity-0')), 'a wheel advance brought the chrome back over the slide').toBe(true);
	// A mouse move over the SLIDE brings it back (the slide row covers the backdrop that used to listen).
	await page.mouse.move(vp.width / 2, vp.height / 2);
	await page.mouse.move(vp.width / 2 + 30, vp.height / 2 + 10);
	await expect(top).toHaveCSS('opacity', '1');
	// …and a mouse click on the slide leaves it showing.
	await page.mouse.click(vp.width / 2 + 30, vp.height / 2 + 10);
	await expect(top).toHaveCSS('opacity', '1');
	// Leaving full screen puts the docked layout back.
	await page.keyboard.press('Escape');
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
	await expect(dialog.locator('[data-present-immersive]')).toHaveCount(0);
	await expect(dialog).toBeVisible();
});

test('@gecko `f` toggles full screen', async ({ page }) => {
	await page.keyboard.press('f');
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
	await page.keyboard.press('f');
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});

test('@gecko Escape leaves full screen without closing Present', async ({ page }) => {
	// The two-step every video player has trained people to expect, and the reason the
	// overlay's Escape branch consults the document first: Safari DELIVERS the keydown
	// that leaves fullscreen (Chromium and Firefox swallow it), so an unguarded handler
	// dropped the presenter back into the editor mid-sentence on a Mac.
	//
	// This run is ALSO the third case, and it is why the overlay exits fullscreen itself
	// instead of leaving it to the browser: headless Chromium under Playwright neither
	// swallows the synthesized Escape nor acts on it, so a handler that merely declined
	// to close would leave the reader fullscreen with Escape no longer doing anything.
	// The assertion below therefore holds on every engine, however it routes the key.
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await dialog.getByRole('button', { name: 'Fullscreen' }).click();
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);

	await page.keyboard.press('Escape');
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
	await expect(dialog).toBeVisible();

	// The second press is the one that ends the talk.
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

test('@gecko closing Present hands the window back', async ({ page }) => {
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await dialog.getByRole('button', { name: 'Fullscreen' }).click();
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
	await dialog.getByRole('button', { name: 'Exit present' }).click();
	await expect(dialog).toBeHidden();
	// Otherwise the EDITOR is left full-screen, in a state nothing on screen explains.
	await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});
