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
			// The copy is already on screen: no entry slide, so the trace starts from open.
			copy.className = copy.className.replace(/\S*starting:\S*/g, '');
			copy.removeAttribute('id');
			// Slowed down, so every engine samples it mid-flight (WebKit's headless frames are sparse, and the drawer curve is
			// 95% out within a few frames at its real 300 ms). The claim is the mechanism, a transition that turns around.
			copy.style.transitionDuration = '3s';
			real.parentElement?.appendChild(copy);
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
		await page.keyboard.press('Escape');
		// The closing sheet is the same node, still mounted, and moving out.
		await expect(sheet).toHaveCount(0); // no OPEN sheet left
		const lastSeen = await handle?.evaluate(async (el) => {
			let last = 0;
			while (el.isConnected) {
				const t = getComputedStyle(el).translate;
				const [x, y = '0px'] = t === 'none' ? ['0px'] : t.split(' ');
				const part = (v: string, size: number) => (v.endsWith('%') ? Math.abs(parseFloat(v)) : (Math.abs(parseFloat(v)) / size) * 100);
				last = Math.max(part(x, (el as HTMLElement).offsetWidth), part(y, (el as HTMLElement).offsetHeight));
				await new Promise<void>((r) => requestAnimationFrame(() => r()));
			}
			return last;
		});
		// Unmounted only once it had slid (nearly) all the way out.
		expect(lastSeen).toBeGreaterThan(95);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});
});
