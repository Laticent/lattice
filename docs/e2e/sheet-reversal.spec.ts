import type { Locator, Page } from '@playwright/test';
import { expect, gotoStudio, test } from './studio-fixture';

// A SHEET TURNS AROUND FROM WHERE IT IS (engineering/motion.md rule 8).
//
// Sheets slide on a `translate` transition, not keyframes, so a sheet reopened while it closes heads back from its
// current position instead of jumping to the edge and sliding in again. The reversal is a property of the sheet's
// STYLES, so it is asserted on a copy of the real sheet node, which no React render touches: the copy flips
// `data-state` the way Radix does, and nothing on the main thread can delay the flip (a long task before a reversal
// makes Chrome finish it at once, motion.md rule 8 "The limit"). The second test drives the real sheet: Radix keeps
// a closing sheet mounted until its slide ends (`lx-hold`), so it never vanishes mid-slide.
//
// Chromium at 1440 px (`desktop`) and 390 px (`mobile`; tablet has neither launcher at 820 px and skips), and WebKit on the iPhone 15 Pro profile (`webkit-phone`).
// All three are emulation: a real iPhone is UNVERIFIED here.

async function openSheet(page: Page, phone: boolean): Promise<Locator> {
	await gotoStudio(page);
	await page.getByRole('button', { name: phone ? 'Menu' : 'Version history', exact: true }).first().click();
	const sheet = page.locator('[data-slot="sheet-content"][data-state="open"]').last();
	await expect(sheet).toHaveAttribute('data-settled', '');
	return sheet;
}

test.describe('a sheet reverses mid-slide', () => {
	test('@crosswidth @webkit-phone reopened while it closes, it heads back from where it is', async ({ page }, info) => {
		const sheet = await openSheet(page, /mobile|phone/.test(info.project.name));
		const trace = await sheet.evaluate(async (real) => {
			const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
			const copy = real.cloneNode(true) as HTMLElement;
			copy.removeAttribute('id');
			real.parentElement?.appendChild(copy);
			// A new node takes its @starting-style entry first: let it finish, so the trace starts from open.
			await frame();
			await Promise.all(copy.getAnimations().map((x) => x.finished.catch(() => undefined)));
			// Slowed down, so every engine samples it mid-flight (WebKit's headless frames are sparse, and the drawer curve is
			// 95% out within a few frames at its real 300 ms). The claim is the mechanism, a transition that turns around.
			copy.style.transitionDuration = '3s';
			const at = () => {
				const t = getComputedStyle(copy).translate;
				if (t === 'none') return 0;
				const [x, y = '0px'] = t.split(' ');
				const part = (v: string, size: number) => (v.endsWith('%') ? Math.abs(parseFloat(v)) : (Math.abs(parseFloat(v)) / size) * 100);
				return Math.max(part(x, copy.offsetWidth), part(y, copy.offsetHeight));
			};
			await frame();
			await frame();
			copy.dataset.state = 'closed';
			let before = 0;
			for (let i = 0; i < 300 && before < 25; i++) {
				await frame();
				before = at();
			}
			copy.dataset.state = 'open';
			const after: number[] = [];
			for (let i = 0; i < 4; i++) {
				await frame();
				after.push(at());
			}
			copy.remove();
			return { before, after };
		});
		// It was well on its way out when it turned around...
		expect(trace.before).toBeGreaterThanOrEqual(25);
		expect(trace.before).toBeLessThan(90);
		// ...and the first frame after is between there and open: no jump to the edge, no snap to open.
		expect(trace.after[0]).toBeGreaterThan(0);
		expect(trace.after[0]).toBeLessThanOrEqual(trace.before);
		// It keeps heading in.
		for (let i = 1; i < trace.after.length; i++) expect(trace.after[i]).toBeLessThanOrEqual(trace.after[i - 1]);
	});

	test('@crosswidth @webkit-phone a closing sheet stays until its slide ends', async ({ page }, info) => {
		const sheet = await openSheet(page, /mobile|phone/.test(info.project.name));
		const handle = await sheet.elementHandle();
		const overlay = await page.locator('[data-slot="sheet-overlay"]').last().elementHandle();
		// The watch starts, then the close fires, in one call inside the page: a Playwright round trip between the two can
		// outlast the 300 ms exit under load, and the box would be gone before anything watched it.
		const seen = await handle?.evaluate(async (el, scrim) => {
			let last = 0;
			// The frame each node left the page in. Rule 9 is about frames: the overlay is never gone in a frame before the
			// box. When a stalled frame ends both holds at once, the engine picks which `animationend` runs first, and that
			// order inside one frame is never drawn, so the test does not read it.
			let frame = 0;
			let boxGone = -1;
			// -1: still there. An overlay already gone before the first frame here left before any frame the box can leave in.
			let overlayGone = scrim?.isConnected ? -1 : Number.NEGATIVE_INFINITY;
			const watch = new MutationObserver(() => {
				if (!el.isConnected && boxGone < 0) boxGone = frame;
				if (scrim && !scrim.isConnected && overlayGone < 0) overlayGone = frame;
			});
			watch.observe(document.body, { childList: true, subtree: true });
			document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
			// The closing sheet is the same node, still mounted, and moving out.
			let closed = false;
			while (el.isConnected) {
				if (el.getAttribute('data-state') === 'closed') closed = true;
				const t = getComputedStyle(el).translate;
				const [x, y = '0px'] = t === 'none' ? ['0px'] : t.split(' ');
				const part = (v: string, size: number) => (v.endsWith('%') ? Math.abs(parseFloat(v)) : (Math.abs(parseFloat(v)) / size) * 100);
				last = Math.max(part(x, (el as HTMLElement).offsetWidth), part(y, (el as HTMLElement).offsetHeight));
				await new Promise<void>((r) => requestAnimationFrame(() => r()));
				frame++;
			}
			watch.disconnect();
			return { closed, last, overlayFirst: !scrim || (overlayGone !== -1 && overlayGone < boxGone) };
		}, overlay);
		// Escape closed it, the same node...
		expect(seen?.closed).toBe(true);
		// ...unmounted only once it had slid (nearly) all the way out...
		expect(seen?.last).toBeGreaterThan(95);
		// ...and the overlay did not leave in an earlier frame than the box (motion.md rule 9: the overlay leaves last).
		expect(seen?.overlayFirst).toBe(false);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('@crosswidth @webkit-phone with reduced motion, a sheet fades in and out without sliding', async ({ page }, info) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await gotoStudio(page);
		const phone = /mobile|phone/.test(info.project.name);
		// A Radix sheet (the drawer, or Version history), then the kept-mounted Share sheet. The record is the sheet's own
		// `transitionrun` events, which fire however slowly frames arrive.
		await page.evaluate(() => {
			const w = window as unknown as { __rm: string[] };
			w.__rm = [];
			document.addEventListener(
				'transitionrun',
				(e) => {
					const t = e.target as Element;
					if (t.matches?.('[data-slot="sheet-content"],[data-slot="persistent-surface-box"]')) w.__rm.push(`${t.getAttribute('data-state')}:${e.propertyName}`);
				},
				true,
			);
		});
		for (const name of [phone ? 'Menu' : 'Version history', 'Share']) {
			await page.evaluate(() => {
				(window as unknown as { __rm: string[] }).__rm = [];
			});
			await page.getByRole('button', { name, exact: true }).first().click();
			await expect(page.getByRole('dialog').last()).toBeVisible();
			await expect.poll(() => page.evaluate(() => (window as unknown as { __rm: string[] }).__rm)).toContain('open:opacity');
			// Fully in before it closes: a close while opacity is still 0 has nothing to fade.
			await expect
				.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-slot="sheet-content"][data-state="open"],[data-slot="persistent-surface-box"][data-state="open"]')].map((e) => getComputedStyle(e).opacity).pop()))
				.toBe('1');
			await page.keyboard.press('Escape');
			await expect(page.getByRole('dialog')).toHaveCount(0);
			const rm = await page.evaluate(() => (window as unknown as { __rm: string[] }).__rm);
			// It faded in, and it never slid, opening or closing. (The close's own fade is not required here: on a stalled
			// frame WebKit can hide a closing box before its fade is ever run; the swipe spec covers a close that fades.)
			expect(rm.filter((r) => r.endsWith(':translate')), name).toEqual([]);
		}
	});
});
