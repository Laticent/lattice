import type { Locator, Page } from '@playwright/test';
import { expect, gotoStudio, test } from './studio-fixture';

// A PHONE SHEET CLOSES ON A SWIPE DOWN FROM ITS HEADER (engineering/motion.md rule 10, ui/swipe-dismiss.ts).
//
// Chromium drives real touch input through CDP, so the browser's pan decision takes part; WebKit gets synthetic
// touch-type pointer events (see `drag`). Neither is a finger on a phone (scroll chaining, the iOS edge gesture): that
// is UNVERIFIED until the 📱 devices desk checks it on an iPhone.
//
// Chromium at 390 px (`mobile`) and WebKit on the iPhone 15 Pro profile (`webkit-phone`), both emulation.

async function openDrawer(page: Page): Promise<Locator> {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Menu', exact: true }).first().click();
	const sheet = page.locator('[data-slot="sheet-content"][data-state="open"]').last();
	await expect(sheet).toHaveAttribute('data-settled', '');
	return sheet;
}

/** Opens the kept-mounted Share sheet and waits for its slide in to end. */
async function openShare(page: Page): Promise<{ share: Locator; box: Locator }> {
	const share = page.getByRole('button', { name: 'Share', exact: true }).first();
	await share.click();
	const box = page.locator('[data-slot="persistent-surface-box"][data-state="open"]');
	await expect(box).toBeVisible();
	await box.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))));
	return { share, box };
}

/**
 * Drags from `startY` (px below the sheet's top edge, at its horizontal middle, or the middle of `on`) down by `dy` px
 * over `ms`, in `steps`. In Chromium the drag is REAL touch input (CDP `Input.dispatchTouchEvent`), so the browser's own
 * touch handling takes part: a drag the browser turns into a pan ends in a pointercancel and fails these tests. WebKit has
 * no such channel here, so it gets synthetic touch-type pointer events, which prove the sheet's logic only.
 */
async function drag(sheet: Locator, { startY = 20, dy, ms, steps = 8, on }: { startY?: number; dy: number; ms: number; steps?: number; on?: string }) {
	const page = sheet.page();
	// The gesture code loads on the sheet's first open (swipe-dismiss-hook.ts): wait for it to be wired, not for a clock.
	await expect(sheet).toHaveAttribute('data-swipe-ready', '');
	const start = await sheet.evaluate(
		(el, a) => {
			const r = el.getBoundingClientRect();
			const c = a.on ? el.querySelector(a.on)?.getBoundingClientRect() : null;
			return { x: c ? c.left + c.width / 2 : r.left + r.width / 2, y: c ? c.top + c.height / 2 : r.top + a.startY, height: (el as HTMLElement).offsetHeight };
		},
		{ startY, on: on ?? null },
	);
	const offset = () => sheet.evaluate((el) => {
		const t = getComputedStyle(el).translate;
		return t === 'none' ? 0 : Math.abs(parseFloat(t.split(' ')[1] ?? '0'));
	});
	let followed = 0;
	if (page.context().browser()?.browserType().name() === 'chromium') {
		const cdp = await page.context().newCDPSession(page);
		// The gesture's pace rides on each event's own `timestamp`, not on sleeping between events: the hook reads the
		// release speed from event times, so the moves can go back to back and still be a slow drag or a fast flick.
		const t0 = Date.now() / 1000;
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number, at: number) =>
			cdp.send('Input.dispatchTouchEvent', { type, timestamp: t0 + at / 1000, touchPoints: type === 'touchEnd' ? [] : [{ x: start.x, y, id: 1 }] });
		await touch('touchStart', start.y, 0);
		for (let i = 1; i <= steps; i++) {
			await touch('touchMove', start.y + (dy * i) / steps, (ms * i) / steps);
			followed = Math.max(followed, await offset());
		}
		await touch('touchEnd', start.y + dy, ms);
		await cdp.detach();
		return { height: start.height, followed };
	}
	return sheet.evaluate(
		async (el, a) => {
			const target = document.elementFromPoint(a.x, a.y) ?? el;
			const fire = (type: string, y: number, t: EventTarget = target) =>
				t.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: a.x, clientY: y, bubbles: true, cancelable: true, composed: true }));
			// This paces the GESTURE, it waits for no result. WebKit cannot set an event's time, so the drag's speed is real time between moves. setTimeout never fires early, so load only slows a drag: the slow drag still settles, and the 40% drag closes at any speed; a flick has no waits at all.
			const wait = (n: number) => new Promise((res) => setTimeout(res, n)); // flaky-ok: gesture pacing, see above
			fire('pointerdown', a.y);
			let seen = 0;
			for (let i = 1; i <= a.steps; i++) {
				// A flick (under 100 ms) fires back to back: no clock between its moves, so load cannot slow it.
				if (a.ms >= 100) await wait(a.ms / a.steps); // flaky-ok: gesture pacing, see `wait` above
				fire('pointermove', a.y + (a.dy * i) / a.steps, el);
				const t = getComputedStyle(el).translate;
				seen = Math.max(seen, t === 'none' ? 0 : Math.abs(parseFloat(t.split(' ')[1] ?? '0')));
			}
			fire('pointerup', a.y + a.dy, el);
			return { height: (el as HTMLElement).offsetHeight, followed: seen };
		},
		{ x: start.x, y: start.y, dy, ms, steps },
	);
}

test.describe('swipe down to dismiss a phone sheet', () => {
	test('@mobile @webkit-phone a slow, short drag follows the finger and settles back', async ({ page }) => {
		const sheet = await openDrawer(page);
		const { height, followed } = await drag(sheet, { dy: 120, ms: 1200 });
		expect(120).toBeLessThan(height * 0.4);
		// It tracked the finger, 1:1.
		expect(followed).toBeGreaterThan(100);
		// Released slowly short of 40%: it settles back open.
		await expect(sheet).toHaveAttribute('data-state', 'open');
		await expect.poll(() => sheet.evaluate((el) => getComputedStyle(el).translate)).toBe('none');
	});

	test('@mobile @webkit-phone a drag past 40% of the height closes it', async ({ page }) => {
		const sheet = await openDrawer(page);
		const height = await sheet.evaluate((el) => (el as HTMLElement).offsetHeight);
		await drag(sheet, { dy: Math.ceil(height * 0.45), ms: 1500, steps: 12 });
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('@mobile @webkit-phone a fast, short flick closes it', async ({ page }) => {
		const sheet = await openDrawer(page);
		await drag(sheet, { dy: 80, ms: 60, steps: 4 });
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('@mobile @webkit-phone a drag below the header, or on a control, does not move the sheet', async ({ page }) => {
		const sheet = await openDrawer(page);
		const body = await drag(sheet, { startY: 200, dy: 300, ms: 300 });
		expect(body.followed).toBe(0);
		const control = await drag(sheet, { dy: 300, ms: 300, on: 'button' });
		expect(control.followed).toBe(0);
		await expect(sheet).toHaveAttribute('data-state', 'open');
	});

	test('@mobile @webkit-phone the kept-mounted Share sheet closes on a flick too, and opens again', async ({ page }) => {
		await gotoStudio(page);
		const { share, box } = await openShare(page);
		await drag(box, { dy: 80, ms: 60, steps: 4 });
		await expect(page.getByRole('dialog', { name: 'Share' })).toHaveCount(0);
		// It stays mounted (`persistent`); the next open slides it back in from the edge, with no swipe position left over.
		await share.click();
		await expect(box).toBeVisible();
		await expect.poll(() => box.evaluate((el) => el.style.translate)).toBe('');
	});

	test('@mobile @webkit-phone with reduced motion, a swiped Share sheet fades where the finger left it', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await gotoStudio(page);
		const { box } = await openShare(page);
		// The record is the box's own transition events, which fire however slowly frames arrive.
		await box.evaluate((node) => {
			const w = window as unknown as { __rmSwipe: string[] };
			w.__rmSwipe = [];
			node.addEventListener('transitionrun', (e) => {
				if (e.target === node) w.__rmSwipe.push(`${node.getAttribute('data-state')}:${(e as TransitionEvent).propertyName}`);
			});
		});
		await drag(box, { dy: 90, ms: 60, steps: 4 });
		await expect(page.getByRole('dialog', { name: 'Share' })).toHaveCount(0);
		const runs = await page.evaluate(() => (window as unknown as { __rmSwipe: string[] }).__rmSwipe);
		// Closing, it never ran a translate transition: it did not slide back up from where the finger left it.
		expect(runs.filter((r) => r === 'closed:translate')).toEqual([]);
	});

	test('@mobile a real touch tap on a header control still acts', async ({ page }) => {
		const sheet = await openDrawer(page);
		const back = sheet.getByRole('button', { name: 'Back to Deck' });
		const r = await back.boundingBox();
		if (!r) throw new Error('the drawer header has no Back to Deck control');
		const cdp = await page.context().newCDPSession(page);
		const at = { x: r.x + r.width / 2, y: r.y + r.height / 2, id: 1 };
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await cdp.detach();
		// The tap went to the control, not to a swipe: the drawer closes by its own Back.
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('@mobile a real touch drag in the body scrolls the body and leaves the sheet in place', async ({ page }) => {
		await gotoStudio(page);
		const { box } = await openShare(page);
		const scroller = box.locator('.overflow-y-auto').first();
		const r = await scroller.boundingBox();
		if (!r) throw new Error('the Share sheet has no scrolling body');
		const cdp = await page.context().newCDPSession(page);
		const x = r.x + r.width / 2;
		const y0 = r.y + Math.min(400, r.height - 20);
		const t0 = Date.now() / 1000;
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: t0, touchPoints: [{ x, y: y0, id: 1 }] });
		for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: t0 + i * 0.03, touchPoints: [{ x, y: y0 - i * 25, id: 1 }] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: t0 + 0.33, touchPoints: [] });
		await cdp.detach();
		await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
		expect(await box.evaluate((el) => getComputedStyle(el).translate)).toBe('none');
	});

	test('@mobile @webkit-phone a lazy sheet opened cold still animates its settle', async ({ page }) => {
		// Hold the panel's code back, so the shell slides in first and the real sheet replaces it with its entry off
		// (`instant`, NO_ENTER): the path where a settle once snapped. The hold is released by the route, not by a clock
		// the test waits on.
		let release: () => void = () => {};
		const held = new Promise<void>((r) => {
			release = r;
		});
		await page.route('**/ShareSheet.*.js', async (route) => {
			await held;
			await route.continue();
		});
		await gotoStudio(page);
		// Share loads its panel on first open (lazy-panel.tsx): the real sheet replaces the shell with its entry off.
		await page.getByRole('button', { name: 'Share', exact: true }).first().click();
		// The shell is up and has finished sliding in; now let the panel's code arrive.
		const shell = page.locator('[data-slot="sheet-content"][data-state="open"], [data-slot="persistent-surface-box"][data-state="open"]').last();
		await expect(shell).toBeVisible();
		await shell.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))));
		release();
		const box = page.locator('[data-slot="persistent-surface-box"][data-state="open"]');
		// The real sheet is in, carrying NO_ENTER (`instant`).
		await expect(box).toHaveClass(/starting:translate-none!|data-\[state=open\]:transition-none!/);
		await box.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))));
		// The settle is read as the browser's own transition, not by counting frames: a slow machine draws one frame of a
		// 400 ms slide, or none, and the slide still ran. The release drops the inline position; right then, before any time
		// passes, the transition this starts says where it begins and how long it runs, and set to 60 ms it says where the sheet
		// is by then. A snap starts none, or is already at rest there.
		await box.evaluate((node) => {
			const w = window as unknown as { __settle: { from: string; at60: number; ms: number; ended: boolean } | 'snapped' | null };
			w.__settle = null;
			let followed = false;
			const watch = new MutationObserver(() => {
				const held = (node as HTMLElement).style.translate !== '';
				followed ||= held;
				if (held || !followed) return;
				watch.disconnect();
				const slide = node.getAnimations().find((a) => (a as CSSTransition).transitionProperty === 'translate');
				const effect = slide?.effect as KeyframeEffect | undefined;
				if (!slide || !effect) {
					w.__settle = 'snapped';
					return;
				}
				slide.currentTime = 60;
				const at60 = Number.parseFloat(getComputedStyle(node).translate.split(' ')[1] ?? '0');
				slide.currentTime = 0;
				w.__settle = { from: String(effect.getKeyframes()[0].translate), at60, ms: Number(effect.getComputedTiming().duration), ended: false };
			});
			watch.observe(node, { attributes: true, attributeFilter: ['style'] });
			node.addEventListener('transitionend', (e) => {
				if (e.target === node && (e as TransitionEvent).propertyName === 'translate' && w.__settle && w.__settle !== 'snapped') w.__settle.ended = true;
			});
		});
		await drag(box, { dy: 100, ms: 1200, steps: 12 });
		// From where the finger left it, through a place in between, over a time a person can see (`settleMs` allows no less
		// than 120 ms), to its end.
		const settle = () => page.evaluate(() => (window as unknown as { __settle: unknown }).__settle);
		await expect.poll(settle).toEqual({ from: '0px 100px', at60: expect.any(Number), ms: expect.any(Number), ended: true });
		const { at60, ms } = (await settle()) as { at60: number; ms: number };
		expect(ms).toBeGreaterThanOrEqual(120);
		expect(at60, 'the sheet jumped instead of sliding').toBeGreaterThan(5);
		expect(at60, 'the sheet had not moved 60 ms into its slide').toBeLessThan(95);
		expect(await box.evaluate((node) => getComputedStyle(node).translate)).toBe('none');
	});

	test('@mobile @webkit-phone with reduced motion, a sheet reopened during its swipe close comes back in place', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await gotoStudio(page);
		const { share, box } = await openShare(page);
		await drag(box, { dy: 90, ms: 60, steps: 4 });
		// Reopened at once, inside the close's 300 ms hold, often before the hold's first frame: the position goes either way.
		await share.evaluate((b) => (b as HTMLElement).click());
		await expect(box).toBeVisible();
		await expect.poll(() => box.evaluate((el) => (el as HTMLElement).style.translate)).toBe('');
		await expect.poll(() => box.evaluate((el) => getComputedStyle(el).translate)).toBe('none');
	});
});
