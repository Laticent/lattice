import { expect, type Page, test } from '@playwright/test';
import { openWithCutout, underCutout } from './side-cutout';

// A PHONE HELD SIDEWAYS (#4762). The Playground's header, toolbar and walk bar left the slide 26x15 px there. Now the slide
// has the screen's height, in both views, with Prev and Next beside it; the rest is back when the phone is upright.
// The sizes are what Safari leaves a page (a phone's screen less the browser's own bars), smallest and largest included.

test.use({ hasTouch: true });

const SIDEWAYS = [
	[568, 232],
	[667, 311],
	[750, 338],
	[874, 338],
	[932, 366],
] as const;
const UPRIGHT = [
	[320, 454],
	[375, 553],
	[402, 714],
	[430, 739],
] as const;

async function open(page: Page, view: 'read' | 'edit', [width, height]: readonly [number, number]) {
	await page.setViewportSize({ width, height });
	await page.goto(`/playground/?c=kpi&view=${view}`, { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
}

/** The part of the slide most in view that a person can see: its size on screen, and how much of its height shows. */
const slideSeen = (page: Page) =>
	page.evaluate(() => {
		const frame = document.getElementById('preview') as HTMLIFrameElement;
		const pane = frame.getBoundingClientRect();
		let best = { width: 0, height: 0, whole: 0 };
		for (const s of frame.contentDocument?.querySelectorAll('.feybon > section') ?? []) {
			const r = s.getBoundingClientRect();
			const top = Math.max(0, pane.top + r.top);
			const bottom = Math.min(innerHeight, pane.bottom, pane.top + r.bottom);
			const left = Math.max(0, pane.left + r.left);
			const right = Math.min(innerWidth, pane.right, pane.left + r.right);
			const height = Math.max(0, bottom - top);
			if (height > best.height) best = { width: Math.round(right - left), height: Math.round(height), whole: height / r.height };
		}
		return best;
	});

/** READABLE, as a number: sideways a slide takes at least 80% of the height; upright at least 75% of the width. */
for (const size of SIDEWAYS) {
	for (const view of ['read', 'edit'] as const) {
		test(`${size.join('x')} sideways, ${view}: a whole slide, as tall as the screen allows @webkit-phone${size[0] === 874 ? ' @crosswidth' : ''}`, async ({ page }) => {
			await open(page, view, size);
			await expect(async () => {
				const seen = await slideSeen(page);
				expect(seen.height).toBeGreaterThan(size[1] * 0.8);
				expect(seen.width).toBeGreaterThan(size[0] * 0.55);
				expect(seen.whole).toBeGreaterThan(0.99);
			}).toPass({ timeout: 15_000 });
			await expect(page.locator('.pg-bar')).toBeHidden();
			await expect(page.locator('#pg-pane-editor')).toBeHidden();
		});
	}
}
for (const size of UPRIGHT) {
	test(`${size.join('x')} upright: the slide takes the width @webkit-phone`, async ({ page }) => {
		await open(page, 'read', size);
		await expect.poll(async () => (await slideSeen(page)).width, { timeout: 15_000 }).toBeGreaterThan(size[0] * 0.75);
		await expect(page.locator('.pg-bar')).toBeVisible();
	});
}

test('turning the phone sideways and back keeps the view, the slide and the words in the editor @webkit-phone @crosswidth', async ({ page }) => {
	await open(page, 'edit', [402, 714]);
	const editor = page.locator('.cm-content');
	await expect(editor).toContainText('meta');
	const words = await editor.textContent();
	await page.setViewportSize({ width: 874, height: 338 });
	await expect(page.locator('#pg-pane-editor')).toBeHidden();
	await expect.poll(async () => (await slideSeen(page)).height).toBeGreaterThan(270);
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(editor).toBeVisible();
	expect(await editor.textContent()).toBe(words);
	await expect(page.locator('.pg-bar')).toBeVisible();
});

test('sideways, a tap on Next and on Prev steps one slide, and a long label moves no button @webkit-phone @crosswidth', async ({ page }) => {
	await open(page, 'read', [874, 338]);
	const pos = page.locator('.pg-walk-pos');
	const [prev, next] = [page.locator('.pg-walk-step').first(), page.locator('.pg-walk-step.next')];
	await expect(pos).toHaveText(/^1 \/ \d+$/);
	const count = Number((await pos.textContent())?.split('/')[1]);
	await next.tap();
	await expect(pos).toHaveText(`2 / ${count}`);
	await prev.tap();
	await expect(pos).toHaveText(`1 / ${count}`);
	const before = [await prev.boundingBox(), (await next.boundingBox())?.y];
	// The last slide's Next names the next layout: the longest label this column holds.
	await page.goto('/playground/?c=matrix-grid&view=read');
	await expect(pos).toHaveText(/^1 \/ \d+$/);
	const last = Number((await pos.textContent())?.split('/')[1]);
	for (let i = 2; i <= last; i++) {
		await next.tap();
		await expect(pos).toHaveText(`${i} / ${last}`);
	}
	await expect(next).toContainText('Next layout');
	expect([await prev.boundingBox(), (await next.boundingBox())?.y]).toEqual(before);
	const label = await next.evaluate((el) => ({ over: el.scrollWidth - el.clientWidth, bottom: el.getBoundingClientRect().bottom }));
	expect(label.over, 'the label is not cut off').toBeLessThanOrEqual(0);
	expect(label.bottom).toBeLessThanOrEqual(338);
});

for (const view of ['read', 'edit']) {
	test(`the Playground (${view}) keeps its text, buttons and slide clear of the camera cutout`, async ({ page }) => {
		await page.setViewportSize({ width: 874, height: 338 });
		await openWithCutout(page, `/playground/?c=kpi&view=${view}`);
		await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
		const { read, covered } = await underCutout(page, 'body');
		expect(read, 'there was something to check').toBeGreaterThanOrEqual(view === 'read' ? 6 : 1);
		expect(covered).toEqual([]);
	});
}

/** Opens Send feedback from the home page's menu, sideways, and checks it against the cutout. */
function feedbackIsClear(box: 'bottom' | 'right') {
	return async ({ page }: { page: Page }) => {
		await page.setViewportSize({ width: 874, height: 338 });
		await openWithCutout(page, '/');
		const menu = page.getByRole('button', { name: 'Menu', exact: true });
		await expect(async () => {
			if (!(await page.getByRole('dialog', { name: 'Feybon' }).isVisible())) await menu.click();
			await expect(page.getByRole('dialog', { name: 'Feybon' })).toBeVisible({ timeout: 1000 });
		}).toPass();
		await page.getByRole('dialog', { name: 'Feybon' }).getByRole('button', { name: 'Send feedback' }).click();
		const sheet = page.getByRole('dialog', { name: 'Send feedback' });
		await expect(sheet).toBeVisible();
		await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		expect((await sheet.boundingBox())?.x, `the ${box} sheet`)[box === 'bottom' ? 'toBe' : 'toBeGreaterThan'](0);
		const { read, covered } = await underCutout(page, '[role="dialog"]:has(#feedback-text)');
		expect(read, 'there was something to check').toBeGreaterThan(8);
		expect(covered).toEqual([]);
	};
}
test('Send feedback keeps its text and buttons clear of the camera cutout', feedbackIsClear('bottom'));

test.describe('with a mouse', () => {
	test.use({ hasTouch: false });
	test('Send feedback at the right edge keeps clear of the camera cutout too', feedbackIsClear('right'));
	test('a short desktop window keeps its toolbar and editor', async ({ page }) => {
		await open(page, 'edit', [900, 400]);
		await expect(page.locator('.pg-bar')).toBeVisible();
		await expect(page.locator('#pg-pane-editor')).toBeVisible();
	});
});
