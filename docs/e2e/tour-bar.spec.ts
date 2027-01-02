import type { Page } from '@playwright/test';
import { RENDER_NOTICES } from './storage-pin';
import { expect, gotoStudio, test } from './studio-fixture';
import { halfCoveredNow, watchHalfCovered } from './tour-half-covered';

// The tour's bar holds still. Its two buttons are 44 px, side by side, and stand in the same place whatever the line is
// and whether the tour talks or is paused (owner, 2027-01-02: icon buttons, side by side). Text enlarged on the
// smallest phone puts one above the other, so the words keep their room.

test.describe.configure({ timeout: 90_000 });

const LINES = ['Share.', 'Click the X, or press Escape, and you are back in the editor.', 'Share is where a deck leaves the building. Everything you can send lives in this one panel, and each row says what it makes.'];

interface Place {
	bar: number[];
	toggle: number[];
	stop: number[];
}
const places = (page: Page): Promise<Place> =>
	page.evaluate(() => {
		const at = (s: string) => {
			const r = document.querySelector(s)?.getBoundingClientRect();
			if (!r) throw new Error(`no ${s}`);
			return [r.left, r.top, r.width, r.height].map(Math.round);
		};
		return { bar: at('.vetrina-caption'), toggle: at('.vetrina-pause, .vetrina-continue'), stop: at('.vetrina-exit') };
	});
/** Put `text` in the bar, as the tour's next line would, and measure. */
const withLine = async (page: Page, text: string): Promise<Place> => {
	await page.locator('.vetrina-narration').evaluate((el, t) => {
		el.textContent = t;
	}, text);
	return places(page);
};
async function onTurn(page: Page): Promise<void> {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await gotoStudio(page, { query: '?lesson=present' });
	await expect(page.locator('.vetrina-narration')).toContainText('Click Present', { timeout: 30_000 });
}

test('the buttons are 44 px and stay where they are, from line to line and when it pauses @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await onTurn(page);
	const first = await places(page);
	expect([first.toggle.slice(2), first.stop.slice(2)]).toEqual([
		[44, 44],
		[44, 44],
	]);
	expect(first.toggle[1]).toBe(first.stop[1]); // side by side
	expect(first.stop[0] - first.toggle[0]).toBe(48);
	const turn = (await page.locator('.vetrina-narration').textContent()) ?? '';
	for (const l of LINES) {
		const now = await withLine(page, l);
		expect([now.toggle, now.stop], l).toEqual([first.toggle, first.stop]);
		// Nothing sticks out of the bar.
		expect(now.stop[1] + 44).toBeLessThan(now.bar[1] + now.bar[3]);
		expect(now.toggle[1]).toBeGreaterThan(now.bar[1]);
	}
	// A short line and a paused tour have the same bar.
	const short = await withLine(page, LINES[0]);
	await withLine(page, turn);
	await page.getByRole('button', { name: 'Pause', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveAttribute('title', 'Play');
	expect(await places(page)).toEqual(short);
});

test('with enlarged text on the smallest phone they stand one above the other @mobile', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.addInitScript(() =>
		addEventListener('DOMContentLoaded', () => {
			document.head.append(Object.assign(document.createElement('style'), { textContent: ':root{--vt-caption-size:20px}' }));
		}),
	);
	await onTurn(page);
	const { toggle, stop } = await places(page);
	expect(stop[0]).toBe(toggle[0]);
	expect(stop[1] - toggle[1]).toBe(48);
});

// Seen 2027-01-02 on an upright tablet: part of New slide stuck out from behind the bar. On a phone the bar's foot stood on
// the line of the slide strip.
test('at no width does the bar cover part of a button, or touch the slide strip', async ({ page }) => {
	await watchHalfCovered(page);
	await onTurn(page);
	const gap = () => page.evaluate(() => (document.querySelector('[data-strip]')?.closest('[data-tour-clear]')?.getBoundingClientRect().top ?? 0) - (document.querySelector('.vetrina-caption')?.getBoundingClientRect().bottom ?? 0));
	const wrong: string[] = [];
	for (const width of [320, 390, 430, 600, 699, 700, 768, 820, 900, 980, 1060, 1180, 1280, 1440]) {
		await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 });
		await expect.poll(gap, { message: `${width} px: the bar is 12 px or more above the strip` }).toBeGreaterThanOrEqual(11.5);
		for (const h of await halfCoveredNow(page)) wrong.push(`${width} px: ${h}`);
	}
	expect(wrong).toEqual([]);
});

test.describe('beside a notice', () => {
	test.use({ storageState: RENDER_NOTICES });

	// Seen 2027-01-02: the bar stuck out 4 px on each side over the notice right under it.
	test('on a phone the bar has the same side edges as a notice @mobile @webkit-phone', async ({ page }) => {
		// The browser refuses to keep the decks, so a person with one of their own is told.
		await page.addInitScript(() => {
			if (navigator.storage) navigator.storage.persist = async () => false;
		});
		await gotoStudio(page);
		await page.evaluate(() => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify('# My deck\n\nMy own words.\n')));
		await onTurn(page);
		await expect(page.locator('[data-sonner-toast]')).toBeVisible();
		const sides = (s: string) =>
			page.locator(s).evaluate((el) => {
				const r = el.getBoundingClientRect();
				return [Math.round(r.left), Math.round(r.right)];
			});
		for (const width of [360, 375, 390]) {
			await page.setViewportSize({ width, height: 800 });
			await expect.poll(async () => [await sides('.vetrina-caption'), await sides('[data-sonner-toast]')].map(String).join(' and '), { message: `${width} px` }).toMatch(/^(\d+,\d+) and \1$/);
		}
	});
});

test("in the Playground the bar is off Prev and Next before the tour's first words @crosswidth @webkit-phone @webkit-tablet", async ({ page }) => {
	await page.goto('/playground/');
	await expect(page.locator('#pg-walk')).toBeVisible();
	await expect(async () => {
		await page.evaluate(() => document.dispatchEvent(new CustomEvent('pg-tour-offer')));
		await page.getByRole('button', { name: /without sound/i }).click({ timeout: 1000 });
	}).toPass({ timeout: 30_000 });
	await expect(page.locator('.vetrina-caption')).toHaveCSS('opacity', '1');
	const over = await page.evaluate(() => {
		const a = document.querySelector('.vetrina-caption')?.getBoundingClientRect();
		return [...document.querySelectorAll('.pg-walk-step')].filter((el) => {
			const b = el.getBoundingClientRect();
			return a && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
		}).length;
	});
	expect(over).toBe(0);
});
