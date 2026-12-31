import type { Page } from '@playwright/test';
import { expect, gotoStudio, railButtons, setEditorContent, test } from './studio-fixture';

// COMPOSE KEEPS ITS PLACE WHEN THE PANE CHANGES WIDTH (owner, 2026-12-18: "no jank").
//
// A width change re-wraps every slide above the one you are on, and below a 520px pane every slide bar goes two-row. The
// pane kept its scrollTop while the content above grew, so the slide moved down and out of view: a 60-slide deck on slide
// 41, the divider dragged 200px left, moved it from 8px to 2316px below the pane's top, and the pane showed slides 34-36
// while the preview and the rail said 41. Source (CodeMirror) holds its place; Compose now does too
// (lib/width-anchor.ts).
//
// THE ORACLE (engineering/jank.md §What "jank" means here): not only where the slide settles, but where it was SHOWN on
// every frame of the change. A ResizeObserver this test adds after the page's own runs after Compose's correction and
// before paint, so it reads what the frame paints; a frame where the pane did not change size is read in rAF.

const COMPOSE = 'Compose — rich editor';
const PROSE =
	'The quarter closed ahead of plan because services crossed licenses for the first time, and the margin held while the mix shifted toward recurring work that renews on its own schedule.';

function deck(slides: number): string {
	const out = ['---', 'marp: true', 'palette: indaco', '---', ''];
	for (let i = 1; i <= slides; i++) {
		if (i > 1) out.push('---', '');
		out.push(`## Slide ${i} keeps its place`, '', PROSE, '', PROSE, '');
	}
	return out.join('\n');
}

async function openDeck(page: Page, slides: number, text = deck(slides)): Promise<void> {
	await gotoStudio(page);
	const sourceTab = page.getByRole('button', { name: 'Markdown source', exact: true }).first();
	if (await sourceTab.isVisible().catch(() => false)) await sourceTab.click();
	await setEditorContent(page, text);
	await page.getByRole('button', { name: COMPOSE, exact: true }).first().click();
	await expect(page.locator('#studio-pane-editor .cs-host .ProseMirror > .cs-slide')).toHaveCount(slides);
	await expect(railButtons(page)).toHaveCount(slides);
}

/** The slide's top, from the pane's top, in CSS px. */
function slideTop(page: Page, index: number): Promise<number> {
	return page.evaluate((i) => {
		const host = document.querySelector('#studio-pane-editor .cs-host') as HTMLElement;
		const slide = host.querySelectorAll(':scope > .ProseMirror > .cs-slide')[i] as HTMLElement;
		return slide.getBoundingClientRect().top - host.getBoundingClientRect().top;
	}, index);
}

/** Pick slide `index` (0-based) on the rail and wait until Compose has framed it and holds still. */
async function pick(page: Page, index: number): Promise<number> {
	await railButtons(page).nth(index).click();
	let last = Number.NaN;
	await expect
		.poll(async () => {
			const now = Math.round(await slideTop(page, index));
			const still = now === last && now >= 0 && now < 40;
			last = now;
			return still;
		}, { message: `slide ${index + 1} is framed at the pane's top and still` })
		.toBe(true);
	return slideTop(page, index);
}

/** Start sampling the slide's shown top on every frame. */
function startSampling(page: Page, index: number): Promise<void> {
	return page.evaluate((i) => {
		const w = window as unknown as { __widthSamples?: { w: number; top: number; via: string }[]; __widthStop?: () => void };
		const host = document.querySelector('#studio-pane-editor .cs-host') as HTMLElement;
		const read = (via: string) => {
			const slide = host.querySelectorAll(':scope > .ProseMirror > .cs-slide')[i] as HTMLElement;
			w.__widthSamples?.push({ w: Math.round(host.clientWidth), top: slide.getBoundingClientRect().top - host.getBoundingClientRect().top, via });
		};
		w.__widthSamples = [];
		// The frame on screen before the change, so a change that lands before the next frame still shows two widths.
		read('start');
		// One sample a frame. A frame runs its rAF callbacks BEFORE layout and its ResizeObservers AFTER it, so in a frame the
		// pane resizes in, the rAF read is a geometry no frame paints (Compose corrects it in its observer). That frame's
		// observer read replaces it; this observer was created after Compose's, so it runs after the correction.
		let thisFrame = -1;
		let on = true;
		const ro = new ResizeObserver(() => {
			const samples = w.__widthSamples ?? [];
			if (thisFrame >= 0) samples.splice(thisFrame, 1);
			thisFrame = -1;
			read('ro');
		});
		ro.observe(host);
		const tick = () => {
			if (!on) return;
			thisFrame = w.__widthSamples?.length ?? -1;
			read('raf');
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		w.__widthStop = () => {
			on = false;
			ro.disconnect();
		};
	}, index);
}

async function stopSampling(page: Page): Promise<{ w: number; top: number; via: string }[]> {
	return page.evaluate(async () => {
		const w = window as unknown as { __widthSamples?: { w: number; top: number; via: string }[]; __widthStop?: () => void };
		// Two more frames, so a correction that lands late is shown as the frame it lands in.
		await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
		w.__widthStop?.();
		return w.__widthSamples ?? [];
	});
}

/** Drag the editor|preview divider by `dx` px with the mouse, in `steps` moves. */
async function dragDivider(page: Page, dx: number, steps = 12): Promise<void> {
	const box = await page.locator('[data-slot="resizable-handle"][aria-label="Resize editor and preview"]').boundingBox();
	if (!box) throw new Error('the editor|preview divider is not on the page');
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	for (let i = 1; i <= steps; i++) await page.mouse.move(x + (dx * i) / steps, y);
	await page.mouse.up();
}

const HOLD = 3; // px: the slide may move by a rounding step, never by a line

function expectHeld(samples: { w: number; top: number; via: string }[], before: number, what: string): void {
	const widths = new Set(samples.map((s) => s.w));
	expect(widths.size, `${what}: the pane changed width while sampled`).toBeGreaterThan(1);
	const worst = samples.reduce((a, s) => (Math.abs(s.top - before) > Math.abs(a.top - before) ? s : a), samples[0]);
	expect(Math.abs(worst.top - before), `${what}: a frame showed the slide at ${worst.top.toFixed(1)}px (was ${before.toFixed(1)}px) at pane width ${worst.w} (${worst.via}); ${samples.length} frames`).toBeLessThanOrEqual(HOLD);
}

// `desktop` and `gecko` take `@gecko`; `webkit-tablet` takes only a title without `@crosswidth`, which would also send it to
// the phone, where there is no divider. So each case is registered once per engine tag.
for (const tag of ['@gecko', '@webkit-tablet']) {
	test(`${tag} a divider drag keeps the slide you are on in its place, on every frame`, async ({ page }) => {
		await openDeck(page, 60);
		const before = await pick(page, 40);
		await startSampling(page, 40);
		await dragDivider(page, -200);
		const samples = await stopSampling(page);
		expectHeld(samples, before, 'divider drag 200px left');
		// And back: the slide is still where it was.
		await startSampling(page, 40);
		await dragDivider(page, 200);
		expectHeld(await stopSampling(page), before, 'divider drag back');
	});

	test(`${tag} a window resize keeps the slide you are on in its place, and it stays there on the way back`, async ({ page }) => {
		await page.setViewportSize({ width: 1200, height: 800 });
		await openDeck(page, 14);
		const before = await pick(page, 8);
		for (const width of [1008, 1100, 1200]) {
			await startSampling(page, 8);
			await page.setViewportSize({ width, height: 800 });
			await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
			expectHeld(await stopSampling(page), before, `window to ${width}px`);
		}
	});

	test(`${tag} a tablet's narrow pane keeps the slide you are on in its place as it widens past the two-row bar`, async ({ page }) => {
		// The Chromium `tablet` project takes only @visual and @a11y specs, so this sets its box: 820x1180, a portrait
		// tablet, where Compose's pane is about 380px and every slide bar is two-row. Widening it past 520px makes every bar
		// one row again, 31px shorter per slide above.
		await page.setViewportSize({ width: 820, height: 1180 });
		await openDeck(page, 60);
		const before = await pick(page, 40);
		await startSampling(page, 40);
		await dragDivider(page, 200);
		expectHeld(await stopSampling(page), before, 'tablet divider drag');
	});

	test(`${tag} a reveal that lands with a width change keeps the revealed slide, not the old place`, async ({ page }) => {
		// A slide's Slide settings button frames that slide AND docks the Inspector, which narrows the pane, in one go. The
		// anchor taken before the reveal must not pull the pane back to where it was (maker-checker on this change: slide 12
		// went to 8px, then back to 254px).
		await openDeck(page, 60);
		await pick(page, 9);
		const slide = page.locator('#studio-pane-editor .cs-host .ProseMirror > .cs-slide').nth(11);
		await slide.locator('p').first().click();
		await expect(slide).toHaveClass(/cs-slide-active/);
		const width = await page.evaluate(() => (document.querySelector('#studio-pane-editor .cs-host') as HTMLElement).clientWidth);
		expect(await slideTop(page, 11), 'slide 12 starts lower in the pane').toBeGreaterThan(60);
		await slide.getByRole('button', { name: 'Slide settings' }).first().click();
		await expect.poll(() => page.evaluate(() => (document.querySelector('#studio-pane-editor .cs-host') as HTMLElement).clientWidth), { message: 'the docked panel narrows the pane' }).toBeLessThan(width);
		let last = Number.NaN;
		await expect
			.poll(
				async () => {
					const now = Math.round(await slideTop(page, 11));
					const still = now === last;
					last = now;
					return still && now >= 0 ? now : Number.NaN;
				},
				{ message: 'slide 12 settles framed at the pane top' },
			)
			.toBeLessThan(40);
	});

	test(`${tag} a tablet turning keeps the slide you are on in its place, both ways`, async ({ page }) => {
		// The Jank Desk audit: a rotation 820→1180 at slide 31 left it 1724px above the pane; webkit-tablet's box turned
		// moved it +3343px. Portrait to landscape and back, each a one-frame width change.
		await page.setViewportSize({ width: 820, height: 1180 });
		await openDeck(page, 60);
		const before = await pick(page, 30);
		for (const [width, height] of [
			[1180, 820],
			[820, 1180],
		]) {
			await startSampling(page, 30);
			await page.setViewportSize({ width, height });
			await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
			expectHeld(await stopSampling(page), before, `turned to ${width}x${height}`);
		}
	});

	// Collapsed, the pane is `display: none`: the browser drops its scroll position, and a pick made meanwhile cannot scroll
	// it (#4683). It came back on the last slides in Chromium, and at the top in WebKit.
	// The last slide is a heading alone: it reaches the top only with the room Compose keeps under it, measured on a pane that has a height.
	for (const [name, index] of [
		['where it was', 30],
		['on the slide picked meanwhile', 44],
		['on the last slide, picked meanwhile', 60],
	] as const) {
		test(`${tag} a collapsed editor opens again ${name}`, async ({ page }) => {
			await openDeck(page, 61, `${deck(60)}\n\n---\n\n## The end\n`);
			await pick(page, 30);
			const host = page.locator('#studio-pane-editor .cs-host');
			// Part way into the slide, so "where it was" is more than the slide's top.
			await host.evaluate((el) => el.scrollBy(0, 60));
			await expect.poll(async () => Math.round(await slideTop(page, 30))).toBeLessThan(0);
			const want = index === 30 ? await slideTop(page, 30) : 8;
			await page.getByRole('button', { name: 'Collapse editor', exact: true }).click();
			await expect(host).toBeHidden();
			if (index !== 30) await railButtons(page).nth(index).click();
			await startSampling(page, index);
			await page.getByRole('button', { name: 'Expand editor', exact: true }).click();
			await expect(host).toBeVisible();
			const shown = (await stopSampling(page)).filter((s) => s.w > 0);
			expect(shown.length, 'the pane was shown while sampled').toBeGreaterThan(0);
			for (const s of shown) expect(Math.abs(s.top - want), `slide ${index + 1} on every frame (${s.via})`).toBeLessThanOrEqual(HOLD);
		});
	}
	test(`${tag} an editor collapsed before a reload opens with the caret on screen, low in a long slide`, async ({ page }) => {
		const items = Array.from({ length: 60 }, (_, i) => `- Item ${i + 1}`).join('\n');
		await openDeck(page, 6, `${deck(4)}\n\n---\n\n## Long\n\n${items}\n\n---\n\n## The end\n`);
		await pick(page, 4);
		const host = page.locator('#studio-pane-editor .cs-host');
		const line = host.locator('li', { hasText: /^Item 50$/ });
		await line.click();
		await page.getByRole('button', { name: 'Collapse editor', exact: true }).click();
		await expect(host).toBeHidden();
		await page.reload();
		expect(await page.evaluate(() => localStorage.getItem('feybon-studio-active')), 'the caret line was saved on the way out').toContain('Item 50');
		await page.getByRole('button', { name: 'Expand editor', exact: true }).click();
		await expect(line).toBeInViewport();
		// It stays: nothing pulls the pane back to the slide's top.
		await startSampling(page, 4);
		for (const s of await stopSampling(page)) expect(s.top, `the long slide's top stays above the pane (${s.via})`).toBeLessThan(-100);
	});
}

// A phone held sideways shows the slide alone; Compose stays behind it, laid out at the sideways size (#4792). The slide picked
// before the turn is still the one it opens on. (When a turn built Compose anew, it stopped 70px short of the last slide.)
test.describe('a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
	test('Compose opens on the last slide after the phone was turned and turned back @mobile @webkit-phone @gecko', async ({ page }) => {
		// Short slides: a tall last slide reaches the top without the measured room.
		await openDeck(page, 12, Array.from({ length: 12 }, (_, i) => `## Slide ${i + 1}\n\n- one\n- two\n- three\n`).join('\n---\n\n'));
		await page.locator('button[aria-label="Preview"]:visible').first().click();
		await railButtons(page).nth(11).click();
		await page.setViewportSize({ width: 844, height: 390 });
		await expect(page.locator('#studio-pane-editor .cs-host')).toBeHidden();
		await expect(page.locator('main[data-cinema-stage]')).toBeVisible();
		await page.setViewportSize({ width: 390, height: 844 });
		await page.locator(`button[aria-label="${COMPOSE}"]:visible`).first().click();
		await expect(page.locator('#studio-pane-editor .cs-host')).toBeVisible();
		await expect.poll(async () => Math.abs((await slideTop(page, 11)) - 8), { message: "the last slide is at the pane's top" }).toBeLessThanOrEqual(HOLD);
	});
});
