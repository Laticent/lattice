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

/**
 * Drags from `startY` (px below the sheet's top edge, at its horizontal middle, or the middle of `on`) down by `dy` px
 * over `ms`, in `steps`. In Chromium the drag is REAL touch input (CDP `Input.dispatchTouchEvent`), so the browser's own
 * touch handling takes part: a drag the browser turns into a pan ends in a pointercancel and fails these tests. WebKit has
 * no such channel here, so it gets synthetic touch-type pointer events, which prove the sheet's logic only.
 */
async function drag(sheet: Locator, { startY = 20, dy, ms, steps = 8, on }: { startY?: number; dy: number; ms: number; steps?: number; on?: string }) {
	const page = sheet.page();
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
			// This paces the GESTURE, it waits for no result. WebKit cannot set an event's time, so the drag's speed is real time between moves. setTimeout never fires early, so load only slows a drag: the slow drag still settles, the 40% drag closes at any speed, and the 80 px flick (60 ms) needs a 12x stall to fall under 0.11 px/ms.
			const wait = (n: number) => new Promise((res) => setTimeout(res, n)); // flaky-ok: gesture pacing, see above
			fire('pointerdown', a.y);
			let seen = 0;
			for (let i = 1; i <= a.steps; i++) {
				await wait(a.ms / a.steps); // flaky-ok: gesture pacing, see `wait` above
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
		const share = page.getByRole('button', { name: 'Share', exact: true }).first();
		await share.click();
		const box = page.locator('[data-slot="persistent-surface-box"][data-state="open"]');
		await expect(box).toBeVisible();
		await box.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))));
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
		await page.getByRole('button', { name: 'Share', exact: true }).first().click();
		const box = page.locator('[data-slot="persistent-surface-box"][data-state="open"]');
		await expect(box).toBeVisible();
		await box.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))));
		const el = await box.elementHandle();
		// Sample position and opacity every frame from the release until the box is hidden.
		await el?.evaluate((node) => {
			const w = window as unknown as { __fade: [number, number][] };
			w.__fade = [];
			const tick = () => {
				const cs = getComputedStyle(node);
				const t = cs.translate === 'none' ? 0 : Math.abs(parseFloat(cs.translate.split(' ')[1] ?? '0'));
				w.__fade.push([t, +cs.opacity]);
				if (node.getAttribute('data-hidden') === null && w.__fade.length < 240) requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		await drag(box, { dy: 90, ms: 60, steps: 4 });
		await expect(page.getByRole('dialog', { name: 'Share' })).toHaveCount(0);
		const fade = await page.evaluate(() => (window as unknown as { __fade: [number, number][] }).__fade);
		const released = Math.max(...fade.map(([t]) => t));
		expect(released).toBeGreaterThan(60);
		// While it can still be seen, it stays where the finger left it: no slide back up.
		const peak = fade.findIndex(([t]) => t === released);
		for (const [t, o] of fade.slice(peak)) if (o > 0.05) expect(t).toBeGreaterThan(released - 10);
	});
});
