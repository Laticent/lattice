import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { pastWindow } from './barriers';
import { stubMermaidRuntime } from './mermaid-stub';
import { routeHolds } from './route-hold';
import { SIDE_INSET, underCutout } from './side-cutout';
import { expect, gotoStudio, livePreview, setEditorContent, test } from './studio-fixture';
import { stopped } from './touch-moves';

// ── The collage lightbox, on the REAL Studio preview ────────────────────────────────
//
// `collage` photos enlarge on click. The opener is one kernel (`lib/core/collage-lightbox.mjs`)
// that three hosts call. The Playground and the exported player were driven when it shipped
// (#2635); the Studio never was. The Studio is the odd host: its live preview sits in a
// `pointer-events-none` box, so a click never reaches the frame's own guard. The holder
// (`previewHolderRef` in StudioShell.tsx) hit-tests the click into the SCALED frame itself
// (`tapCollageAt`, docs/src/playground/collage-host.js). A unit test cannot see that path, so
// every arm here clicks at the photo's SCREEN position, never on the in-frame element — a
// frame-locator click dispatches inside the frame and proves nothing about the box.
//
// After a photo closes, the keyboard must be the deck's again: a pointer open must not leave the
// photo focused, or Space or Enter would reopen it. Space is NOT a navigation key in the Studio's
// edit view (`SHELL_KEYMAP` drops it so the editor can type), so the Studio arm asserts that Space
// does not reopen the photo and that ArrowRight still turns the preview. "Space advances" is
// asserted where Space is bound: the exported player (test/integration/export) and Present.

const photos = [
	['Tall portrait', 'photo-tall.jpg'],
	['Wide landscape', 'photo-wide.jpg'],
	['Square', 'photo-square.jpg'],
	['Panorama', 'photo-pano.jpg'],
];
const grid = photos.map(([alt, file]) => `- ![${alt}](sample:${file})`).join('\n');
const deck = `---
marp: true
---

<!-- @meta{class=collage} -->

## First slide

${grid}

---

<!-- @meta{class=collage bleed} -->

## Second slide

${grid}
`;

// The engine paint is not the subject; stub the heavy externals the way the video spec does so
// nothing is network-gated.
test.beforeEach(async ({ context }) => {
	await stubMermaidRuntime(context);
	await context.route(/katex.*\.css($|\?)/, (route) => route.fulfill({ contentType: 'text/css', body: '' }));
	await context.route(/fonts\.googleapis|fonts\.gstatic/, (route) => route.fulfill({ contentType: 'text/css', body: '' }));
});

/** The photo's centre in VIEWPORT coordinates: the frame is CSS-scaled, so scale the in-frame rect. */
async function photoAt(page: Page, index: number): Promise<{ x: number; y: number }> {
	const at = await photoPoint(page, index);
	if (!at) throw new Error(`photo ${index} is not in the preview`);
	return at;
}

function photoPoint(page: Page, index: number) {
	return page.evaluate((i) => {
		const fr = document.querySelector('iframe.live') as HTMLIFrameElement;
		const img = fr.contentDocument?.querySelectorAll('.collage-tile > img')[i] as HTMLElement | undefined;
		if (!img) return null;
		const r = img.getBoundingClientRect();
		const box = fr.getBoundingClientRect();
		const S = box.width / fr.offsetWidth;
		return { x: box.left + (r.left + r.width / 2) * S, y: box.top + (r.top + r.height / 2) * S };
	}, index);
}

async function openStudioDeck(page: Page, source: string = deck) {
	// Type at desktop width, where the editor is on screen, then resize to the project's own box.
	const target = page.viewportSize() ?? { width: 1440, height: 900 };
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, source);
	// The preview follows the caret, which typing left at the end of the deck: move it to slide 1.
	await page.keyboard.press('Control+Home');
	await expect(slideTitle(page)).toHaveText('First slide', { timeout: 15_000 });
	await page.setViewportSize(target);
	await expect(livePreview(page).locator('.collage-tile')).toHaveCount(4, { timeout: 30_000 });
	// Click only a collage that has packed. While its photos load, the list is `data-collage="measuring"` and
	// `visibility: hidden` (collage.styles.css), yet each tile keeps a box in the unpacked grid: a point read then
	// holds still across the reads below, the click lands on a photo nobody can see, `tapCollageAt`'s
	// `elementFromPoint` skips it, and the pack then moves every tile. It failed 2 of 5 on main 2ead5e1d while a
	// full 4-worker suite kept the preview server busy (CPU load alone did not slow the photos enough), and every
	// time once the photos answered 3.5 s late. The measure always ends, at the latest at measure-kit's 4 s cap,
	// as `packed` or `fallback`.
	await expect
		.poll(() => page.evaluate(() => {
			const doc = (document.querySelector('iframe.live') as HTMLIFrameElement | null)?.contentDocument;
			const lists = Array.from(doc?.querySelectorAll('ul.collage-list') ?? []);
			return lists.length > 0 && lists.every((l) => /^(packed|fallback)$/.test(l.getAttribute('data-collage') ?? ''));
		}), { timeout: 30_000, message: 'the collage never finished measuring its photos' })
		.toBe(true);
	// Click only a frame a reader can see. A resize to a phone mounts a fresh preview frame, which holds itself hidden
	// (opacity 0, no pointer events) until its fonts land and it reveals; under load that is seconds after its tiles are
	// in the DOM, and `tapCollageAt` rightly ignores a tap on a hidden frame. Clicking before the reveal failed 3 of 24
	// loaded runs per test on main (followups.d/3087-p4-mobile-load-only-flakes.md).
	await expect
		.poll(() => page.evaluate(() => {
			const fr = document.querySelector('iframe.live') as HTMLIFrameElement | null;
			return !!fr && fr.style.opacity === '1' && fr.style.pointerEvents !== 'none';
		}), { timeout: 30_000, message: 'the live preview never revealed' })
		.toBe(true);
	// The resize re-fits the scaled frame; click only once its box has stopped moving, and only a frame laid out for THIS
	// viewport. Right after a resize to a phone the desktop frame can still be the live one: revealed, steady across two
	// reads, and with its photos off the phone's screen. A loaded run tapped x 833 on a 393 px phone and nothing opened.
	// The two equal reads must both see the collage packed, in the frame that is live then: the wait above may have
	// read a frame the resize is about to replace, and a point read while measuring holds still too.
	let last = '';
	await expect
		.poll(async () => {
			const point = await photoPoint(page, 0);
			const { onScreen, packed } = await page.evaluate(() => {
				const fr = document.querySelector('iframe.live') as HTMLIFrameElement | null;
				const r = fr?.getBoundingClientRect();
				const lists = Array.from(fr?.contentDocument?.querySelectorAll('ul.collage-list') ?? []);
				return {
					onScreen: !!r && r.width > 0 && r.left >= 0 && r.right <= window.innerWidth + 1,
					packed: lists.length > 0 && lists.every((l) => /^(packed|fallback)$/.test(l.getAttribute('data-collage') ?? '')),
				};
			});
			const now = point && packed ? JSON.stringify(point) : 'null';
			const same = now !== 'null' && now === last;
			last = now;
			const p = point;
			return same && onScreen && !!p && p.x >= 0 && p.x <= target.width && p.y >= 0 && p.y <= target.height;
		}, { intervals: [250], timeout: 15_000, message: 'the preview never settled on screen at this viewport' })
		.toBe(true);
	// The bridge is installed by the parent after the frame paints; wait for it rather than race it.
	await expect
		.poll(() => page.evaluate(() => typeof (document.querySelector('iframe.live') as HTMLIFrameElement | null)?.contentWindow?.['__collageOpen' as keyof Window]), {
			timeout: 30_000,
		})
		.toBe('function');
	// Every photo is reachable by keyboard: stamped on the live frame by collage-host.js.
	await expect(livePreview(page).locator('.collage-tile > img[role="button"][tabindex="0"]')).toHaveCount(4);
}

const lightbox = (page: Page) => page.locator('.collage-lightbox');
/**
 * The photo has loaded and the open glide has ended. The glide moves the photo's FRAME (its parent,
 * `.collage-lightbox > div`; lib/core/collage-lightbox.mjs), not the img, so the frame is what has
 * to read `transform: none`; the img carries only the zoom. Before this read the frame, it checked
 * the img, which is untransformed throughout the glide, so it waited for nothing.
 */
const glideDone = async (page: Page) => {
	const img = lightbox(page).locator('img');
	await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
	await expect(img.locator('xpath=..')).toHaveCSS('transform', 'none');
};
/** The lightbox's two windows defined by time (lib/core/collage-lightbox.mjs, lib/core/present-transport.mjs). */
const GHOST_GUARD_MS = 400; // a backdrop close inside the first 400 ms of an open is ignored (the ghost-click guard)
const WHEEL_COOLDOWN_MS = 480; // createWheelGate's cooldown: a flick inside it is not a step
/** Once the ghost-click window has passed, ONE click at `at` closes the lightbox. */
const clickAway = async (page: Page, at: { x: number; y: number }) => {
	await pastWindow(page, GHOST_GUARD_MS);
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toHaveCount(0);
};
const caption = (page: Page) => lightbox(page).locator('p').first();
const counter = (page: Page) => lightbox(page).locator('p').nth(1);
const slideTitle = (page: Page) => livePreview(page).locator('.feybon h2').first();

test('@smoke @crosswidth a click on a photo in the Studio preview opens it; Escape and a click-away close it', async ({ page }, info) => {
	await openStudioDeck(page);
	const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${info.project.name}.png`) });
	await shot('1-closed');

	// OPEN. The click lands on the photo's screen position and crosses the pointer-events-none box.
	const at = await photoAt(page, 1);
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await expect(lightbox(page).locator('img')).toHaveAttribute('src', /photo-wide\.jpg/);
	await expect(caption(page)).toHaveText('Wide landscape');
	await expect(slideTitle(page)).toHaveText('First slide'); // the click opened the photo and did not turn the slide
	await glideDone(page);
	await shot('2-open');

	// ESCAPE closes it.
	await page.keyboard.press('Escape');
	await expect(lightbox(page)).toHaveCount(0);
	await expect(slideTitle(page)).toHaveText('First slide'); // Escape closed the photo and did not turn the slide

	// CLICK-AWAY closes it. The corner is on the backdrop, away from the photo and the close button.
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toBeVisible();
	await clickAway(page, { x: 4, y: 4 });
	await shot('3-closed-again');

	// THE KEYBOARD IS GIVEN BACK. A pointer open must not leave the photo focused (Space or Enter
	// would reopen it), and the keys that turn the preview must still reach the shell.
	await expect(slideTitle(page)).toHaveText('First slide');
	await page.keyboard.press('Space');
	await page.keyboard.press('Enter');
	await expect(lightbox(page)).toHaveCount(0);
	await page.keyboard.press('ArrowRight');
	await expect(slideTitle(page)).toHaveText('Second slide');
	await page.keyboard.press('ArrowLeft');
	await expect(slideTitle(page)).toHaveText('First slide');
});

// The Studio's preview box takes no pointer events, so `:hover` never reaches a tile in the frame. The holder
// hit-tests the pointer instead and marks the tile (`hoverCollageAt`, collage-host.js), which collage.styles.css
// reads beside `:hover`. Driven with a REAL mouse at the photo's screen position, as the click arms above are.
test('@smoke @gecko the photo under the mouse in the Studio preview pops, its neighbors recede, and both reset when the mouse leaves', async ({ page }) => {
	await openStudioDeck(page);
	const tiles = livePreview(page).locator('.collage-tile');
	const at = await photoAt(page, 1);
	await page.mouse.move(at.x - 40, at.y - 40);
	await page.mouse.move(at.x, at.y, { steps: 4 });
	await expect(tiles.nth(1)).toHaveAttribute('data-host-hover', '');
	await expect(tiles.nth(0)).not.toHaveAttribute('data-host-hover', '');
	// The look follows the marker: the hovered tile scales up and the rest drop their opacity.
	await expect.poll(() => tiles.nth(1).evaluate((el) => getComputedStyle(el).transform), { timeout: 5_000 }).not.toBe('none');
	await expect.poll(() => tiles.nth(0).evaluate((el) => Number(getComputedStyle(el).opacity)), { timeout: 5_000 }).toBeLessThan(1);
	// It also reads as something to click: the pointer is the zoom cursor (the holder wears it, because the frame takes
	// no pointer events), and the photo carries the accent ring the keyboard focus draws.
	const holderCursor = () =>
		page.evaluate(() => {
			for (let e = document.querySelector('iframe.live')?.parentElement ?? null; e; e = e.parentElement) if (e.style.cursor) return e.style.cursor;
			return '';
		});
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('zoom-in');
	await expect
		.poll(() => tiles.nth(1).locator('img').evaluate((el) => { const c = getComputedStyle(el); return `${c.outlineStyle} ${c.outlineWidth}`; }), { timeout: 5_000 })
		.toMatch(/^solid [1-9]/);
	await expect.poll(() => tiles.nth(0).locator('img').evaluate((el) => getComputedStyle(el).outlineStyle), { timeout: 5_000 }).toBe('none');
	// Moving off the photo onto the slide's margin takes the cue away again; the next move puts it back.
	const corner = await page.evaluate(() => {
		const b = (document.querySelector('iframe.live') as HTMLIFrameElement).getBoundingClientRect();
		return { x: b.left + 4, y: b.top + 4 };
	});
	await page.mouse.move(corner.x, corner.y, { steps: 4 });
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('');
	await expect(livePreview(page).locator('.collage-tile[data-host-hover]')).toHaveCount(0);
	await page.mouse.move(at.x, at.y, { steps: 4 });
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('zoom-in');
	// Moving to another photo moves the marker; there is never more than one.
	const next = await photoAt(page, 2);
	await page.mouse.move(next.x, next.y, { steps: 6 });
	await expect(tiles.nth(2)).toHaveAttribute('data-host-hover', '');
	await expect(livePreview(page).locator('.collage-tile[data-host-hover]')).toHaveCount(1);
	// Leaving the preview clears it.
	await page.mouse.move(5, 5);
	await expect(livePreview(page).locator('.collage-tile[data-host-hover]')).toHaveCount(0);
	await expect.poll(() => tiles.nth(2).evaluate((el) => getComputedStyle(el).transform), { timeout: 5_000 }).toBe('none');
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('');
});

// A slide change moves no pointer. The slide under a still mouse changes, so the cursor and the marker have to
// follow the slide, not the last mouse move: wheel from a collage onto a text slide with the mouse where it is.
test('@smoke the zoom cursor and the marker leave with the slide when the wheel changes it under a still mouse', async ({ page }) => {
	const planDeck = ['---', 'marp: true', '---', '', '<!-- @meta{layout=collage} -->', '', '## First slide', '', '- ![Tall portrait](sample:photo-tall.jpg)', '- ![Wide landscape](sample:photo-wide.jpg)', '- ![Square](sample:photo-square.jpg)', '- ![Panorama](sample:photo-pano.jpg)', '', '---', '', '## Second slide', '', 'Only words here.'].join('\n');
	await openStudioDeck(page, planDeck);
	const holderCursor = () =>
		page.evaluate(() => {
			for (let e = document.querySelector('iframe.live')?.parentElement ?? null; e; e = e.parentElement) if (e.style.cursor) return e.style.cursor;
			return '';
		});
	const at = await photoAt(page, 1);
	await page.mouse.move(at.x - 40, at.y - 40);
	await page.mouse.move(at.x, at.y, { steps: 4 });
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('zoom-in');
	await page.mouse.wheel(0, 300);
	await expect(slideTitle(page)).toHaveText('Second slide', { timeout: 15_000 });
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('');
	await expect(livePreview(page).locator('.collage-tile[data-host-hover]')).toHaveCount(0);
});

// The same still mouse, with the race made certain. A slide change reaches the frame later than it reaches the Studio
// when the preview's last render was slow: frame-scheduler.ts then holds the next one back by `heavyCoalesceMs` (120 ms),
// so the hit-test the slide change asks for runs first, against the slide just left. That code kept `zoom-in`, and
// nothing tested again: 1 run in 20 under load (#3045). Here a 20x CPU throttle makes the turn onto the second photo
// slide a slow render, so the turn onto the text slide is held back on every run. The fix needs no timing: the render's
// own `onRender` asks for the next hit-test.
test('@smoke the zoom cursor leaves with the slide even when the render of the next slide is held back', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'the CPU throttle is a Chromium DevTools command');
	const collage = ['- ![Tall portrait](sample:photo-tall.jpg)', '- ![Wide landscape](sample:photo-wide.jpg)', '- ![Square](sample:photo-square.jpg)', '- ![Panorama](sample:photo-pano.jpg)'];
	const planDeck = ['---', 'marp: true', '---', '', '<!-- @meta{layout=collage} -->', '', '## First slide', '', ...collage, '', '---', '', '<!-- @meta{layout=collage} -->', '', '## Second slide', '', ...collage, '', '---', '', '## Third slide', '', 'Only words here.'].join('\n');
	await openStudioDeck(page, planDeck);
	const holderCursor = () =>
		page.evaluate(() => {
			for (let e = document.querySelector('iframe.live')?.parentElement ?? null; e; e = e.parentElement) if (e.style.cursor) return e.style.cursor;
			return '';
		});
	const at = await photoAt(page, 1);
	await page.mouse.move(at.x - 40, at.y - 40);
	await page.mouse.move(at.x, at.y, { steps: 4 });
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('zoom-in');
	// The keyboard turns the slides, so the mouse stays where it is and no wheel cooldown (present-transport.mjs
	// `createWheelGate`, 480 ms) can swallow the second turn. Focus leaves the editor first, or PageDown scrolls it.
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
	await page.keyboard.press('PageDown');
	await expect(slideTitle(page)).toHaveText('Second slide', { timeout: 30_000 });
	await page.keyboard.press('PageDown');
	await expect(slideTitle(page)).toHaveText('Third slide', { timeout: 30_000 });
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('');
	await expect(livePreview(page).locator('.collage-tile[data-host-hover]')).toHaveCount(0);
});

test('@parity @webkit-phone a tap on a photo in the Studio preview opens it; a tap on the close button closes it, even one that moves a little', async ({ page }, info) => {
	test.skip(!info.project.use.hasTouch, 'this project models a device with no touchscreen');
	await openStudioDeck(page);
	const at = await photoAt(page, 2);
	await page.touchscreen.tap(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await expect(lightbox(page).locator('img')).toHaveAttribute('src', /photo-square\.jpg/);
	await glideDone(page);
	await page.screenshot({ path: info.outputPath(`touch-open-${info.project.name}.png`) });
	// A finger that moves a little is still tapping; a drag is the viewer's own, even one that comes back.
	for (const name of ['Close photo', 'Previous photo', 'Next photo']) expect(await stopped(page.getByRole('button', { name }), 1, 5, 30, 2), name).toEqual([false, false, true, true]);
	await expect(counter(page)).toHaveText('3 / 4');
	await page.getByRole('button', { name: 'Close photo' }).tap();
	await expect(lightbox(page)).toHaveCount(0);
	// A tap on the backdrop closes it too (after the ghost-click window).
	await page.touchscreen.tap(at.x, at.y);
	await expect(lightbox(page)).toBeVisible();
	await pastWindow(page, GHOST_GUARD_MS);
	await page.touchscreen.tap(4, 4);
	await expect(lightbox(page)).toHaveCount(0);
});

// A mouse drag ends in a `click` too. On a `bleed` slide the tiles cover the slide, so without the
// tap slop (`collageDragged`, lib/core/collage-tap.mjs) a drag that ends on a photo opens it.
test('@smoke @crosswidth a mouse drag that ends on a photo does not open it; a plain click does', async ({ page }, info) => {
	test.skip(Boolean(info.project.use.hasTouch), 'a touch device has no mouse drag');
	await openStudioDeck(page);
	const at = await photoAt(page, 1);
	// Press on the photo, travel 40 px, release: the browser still fires `click`, on the holder.
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await page.mouse.move(at.x + 20, at.y + 10, { steps: 4 });
	await page.mouse.move(at.x + 40, at.y + 20, { steps: 4 });
	await page.mouse.up();
	await expect(slideTitle(page)).toHaveText('First slide');
	await expect(lightbox(page)).toHaveCount(0);
	// ANTI-VACUITY: the same press-and-release without travel opens it, so "nothing opened" above
	// means the drag was refused, not that the photo was unreachable.
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await page.mouse.move(at.x + 3, at.y + 2);
	await page.mouse.up();
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
});

// The viewer's code used to come with the first tap: on a slow phone the click did nothing one could see for seconds (#4939).
test('@smoke the photo viewer is fetched once a collage is on the slide, so the first tap does not wait for it', async ({ page }) => {
	const fetched: string[] = [];
	page.on('requestfinished', (r) => {
		if (/collage-lightbox/.test(r.url())) fetched.push(r.url());
	});
	await openStudioDeck(page);
	const at = await photoAt(page, 1);
	await expect.poll(() => fetched.length, 'fetched with no tap').toBe(1);
	// With the network gone, only code that is already there can open the photo.
	await page.context().setOffline(true);
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toBeVisible();
	expect(fetched).toHaveLength(1);
});

// A phone held sideways keeps a strip at each side for its camera, and a tap there never reaches the page: an iPhone could
// not step back, or on, because the arrow lay under the camera (#4939). Only Chromium can set the strips from a test.
test('@smoke on a phone held sideways the open photo and its buttons keep clear of the camera', async ({ page }) => {
	await openStudioDeck(page);
	const at = await photoAt(page, 3);
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toBeVisible();
	await expect(caption(page)).toHaveText(ALTS[3]);
	await glideDone(page);
	await page.keyboard.press('+');
	await expect(zoomPill(page)).toBeVisible();
	/** How far each button and the photo stand from the left and the right edge. */
	const room = () => lightbox(page).evaluate((box) => Object.fromEntries([...box.querySelectorAll('button, img')].map((el) => {
		const { left, right } = (el.nodeName === 'IMG' ? el.parentElement ?? el : el).getBoundingClientRect();
		return [el.nodeName === 'IMG' ? 'photo' : (el.getAttribute('aria-label') ?? '').slice(0, 10), { left: Math.round(left), right: Math.round(innerWidth - right) }];
	})));
	expect(await room()).toMatchObject({ 'Close phot': { right: 12 }, 'Previous p': { left: 12 }, 'Next photo': { right: 12 }, 'Reset zoom': { left: 12 } });
	// The phone turns with the photo open: the Studio behind it re-arranges, the viewer only follows its CSS. 402 px is the
	// whole screen, where the width limits this photo; 338 px is what Safari's bar leaves. Some phones keep one side only.
	const cdp = await page.context().newCDPSession(page);
	for (const [height, left, right] of [[338, SIDE_INSET, SIDE_INSET], [402, SIDE_INSET, SIDE_INSET], [402, SIDE_INSET, 0], [402, 0, SIDE_INSET]]) {
		await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left, right } });
		await page.setViewportSize({ width: 874, height });
		const now = await room();
		expect(Object.keys(now)).toHaveLength(5);
		for (const [what, gap] of Object.entries(now)) {
			expect(gap.left, `${what}, left, ${height} px high, strips ${left} and ${right}`).toBeGreaterThanOrEqual(left);
			expect(gap.right, `${what}, right, ${height} px high, strips ${left} and ${right}`).toBeGreaterThanOrEqual(right);
		}
		// The caption and the count too.
		if (left && right) expect(await underCutout(page, '.collage-lightbox')).toEqual({ read: expect.any(Number), covered: [] });
	}
});

// ── bleed packs for the deck's own shape (#2641 P4) ──────────────────────────────────────
// A bleed grid is stretched to the slide, so what the layout leaves empty is cropped off each photo.
// The packer used to assume 16:9, so a 4:3 deck cropped about a third of every photo. The live path
// now measures the section and packs for its real aspect, as the CLI does from the deck's size.
test('@smoke the live preview packs a bleed collage for the deck\'s own 4:3 shape', async ({ page }) => {
	const fourThree = `---
marp: true
size: standard
---

<!-- @meta{class=collage bleed} -->

## First slide

${grid}
`;
	await openStudioDeck(page, fourThree);
	await expect(livePreview(page).locator('ul[data-collage="packed"]')).toHaveCount(1, { timeout: 30_000 });
	const m = await page.evaluate(() => {
		const doc = (document.querySelector('iframe.live') as HTMLIFrameElement).contentDocument as Document;
		const sec = doc.querySelector('section.collage') as HTMLElement;
		const crops = [...sec.querySelectorAll('.collage-tile')].map((t) => {
			const i = t.querySelector('img') as HTMLImageElement;
			const r = t.getBoundingClientRect();
			const a = i.naturalWidth / i.naturalHeight;
			const b = r.width / r.height;
			return 1 - Math.min(a / b, b / a);
		});
		return { slide: sec.offsetWidth / sec.offsetHeight, crops };
	});
	// ANTI-VACUITY: this really is a 4:3 canvas with four measured photos.
	expect(m.slide).toBeCloseTo(4 / 3, 2);
	expect(m.crops).toHaveLength(4);
	// Packed for 16:9 these were 0.33; packed for 4:3 the demo set crops 4.4%.
	for (const c of m.crops) expect(c).toBeLessThan(0.08);
});

// ── stepping (#2641 P5) ──────────────────────────────────────────────────────────────────
// The open photo steps through the collage's other photos in written order. The rules (which key,
// how far a swipe must go) are the transport kernel's; the Studio hands them to the opener.
const ALTS = photos.map(([alt]) => alt);

test('@smoke @crosswidth the open photo steps with the arrow keys and the two buttons', async ({ page }) => {
	await openStudioDeck(page);
	const at = await photoAt(page, 0);
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await expect(caption(page)).toHaveText(ALTS[0]);
	await expect(counter(page)).toHaveText('1 / 4');
	await glideDone(page);

	await page.keyboard.press('ArrowRight');
	await expect(caption(page)).toHaveText(ALTS[1]);
	await expect(lightbox(page).locator('img')).toHaveAttribute('src', /photo-wide\.jpg/);
	await expect(counter(page)).toHaveText('2 / 4');
	await page.getByRole('button', { name: 'Next photo' }).click();
	await expect(caption(page)).toHaveText(ALTS[2]);
	await page.keyboard.press('ArrowLeft');
	await page.getByRole('button', { name: 'Previous photo' }).click();
	await expect(caption(page)).toHaveText(ALTS[0]);
	await page.keyboard.press('End');
	await expect(caption(page)).toHaveText(ALTS[3]);
	await page.keyboard.press('ArrowRight');
	await expect(caption(page), 'next from the last wraps to the first').toHaveText(ALTS[0]);
	await page.keyboard.press('Home');
	await expect(counter(page)).toHaveText('1 / 4');

	// The keys went to the photo, not the deck behind it.
	await expect(slideTitle(page)).toHaveText('First slide');
	await page.keyboard.press('Escape');
	await expect(lightbox(page)).toHaveCount(0);
	await expect(slideTitle(page)).toHaveText('First slide');
});

// Each runs twice: untagged for the Chromium projects, and as a @gecko @webkit-tablet twin for the
// two other engines, which only run tests carrying their tag (the desktop project skips any title
// that names @webkit without @crosswidth), per playwright.config.ts. A wheel and a key are engine
// behavior: Blink's answer does not predict Gecko's or WebKit's.
for (const tag of ['', ' @gecko @webkit-tablet']) {
	test(`${tag ? '' : '@smoke @crosswidth '}a plain mouse-wheel flick steps the open photo once per flick; a pinch (ctrl + wheel) never steps${tag}`, async ({ page }) => {
		await openStudioDeck(page);
		const at = await photoAt(page, 0);
		await page.mouse.click(at.x, at.y);
		await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
		await expect(counter(page)).toHaveText('1 / 4');
		await glideDone(page);
		await page.mouse.move(at.x, at.y);

		// One flick is a burst of wheel events; the deck's cooldown turns it into one step. The burst is
		// dispatched in the page, three events in one task, because neither way of sending it from the runner
		// tests the cooldown: awaited one by one on a loaded runner the three reached the page at +0, +195 and
		// +715 ms, past the 480 ms cooldown (two flicks by the gate's rule, so it stepped twice: 3 / 4), and sent
		// together Chromium coalesced them into one event, which passed even with the cooldown set to 0. The
		// real wheel path is driven below (the up-flick and the pinch).
		await lightbox(page).locator('img').evaluate((img, at) => {
			for (const deltaY of [120, 120, 300]) img.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }));
		}, at);
		await expect(counter(page)).toHaveText('2 / 4');
		// Once the cooldown has passed, up is previous: ONE flick steps back.
		await pastWindow(page, WHEEL_COOLDOWN_MS);
		await page.mouse.wheel(0, -120);
		await expect(counter(page)).toHaveText('1 / 4');
		// A zoom waits until the stepped-to photo has loaded (#3197), and the lightbox says so with
		// `aria-busy` on the photo's frame: pinch only once it has, or under load the pinch lands while it
		// loads and is dropped.
		await expect(lightbox(page).locator('img').locator('xpath=..')).not.toHaveAttribute('aria-busy', 'true');
		// A pinch is ctrl + wheel: it zooms (the signal) and never steps. The cooldown is over by now.
		await page.keyboard.down('Control');
		await page.mouse.wheel(0, -400);
		await page.keyboard.up('Control');
		await expect.poll(async () => (await imgScale(page)).scale, { timeout: 5000 }).toBeGreaterThan(1.5);
		await expect(counter(page)).toHaveText('1 / 4');
		// The wheel did not turn the deck behind it.
		await expect(slideTitle(page)).toHaveText('First slide');
	});

	test(`${tag ? '' : '@smoke '}the digit keys 1 to 6 jump to that photo while it is open, and a digit past the set does nothing${tag}`, async ({ page }) => {
		await openStudioDeck(page);
		const at = await photoAt(page, 0);
		await page.mouse.click(at.x, at.y);
		await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
		await glideDone(page);
		await page.keyboard.press('3');
		await expect(caption(page)).toHaveText(ALTS[2]);
		await page.keyboard.press('1');
		await expect(caption(page)).toHaveText(ALTS[0]);
		await page.keyboard.press('4');
		await expect(counter(page)).toHaveText('4 / 4');
		await page.keyboard.press('6');
		await expect(counter(page), 'a four-photo set ignores 6').toHaveText('4 / 4');
		await expect(slideTitle(page)).toHaveText('First slide');
	});
}

/** One finger from (x, y) to (x + dx, y + dy), through the browser's own input pipeline. */
async function swipe(page: Page, at: { x: number; y: number }, dx: number, dy: number) {
	const cdp = await page.context().newCDPSession(page);
	const pt = (x: number, y: number) => ({ x, y, radiusX: 4, radiusY: 4, force: 1 });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(at.x, at.y)] });
	for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(at.x + (dx * i) / 6, at.y + (dy * i) / 6)] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await cdp.detach();
}

test('@parity a swipe on the open photo steps to the next or previous one', async ({ page }, info) => {
	test.skip(!info.project.use.hasTouch, 'this project models a device with no touchscreen');
	test.skip(info.project.name.startsWith('webkit'), 'WebKit exposes no CDP touch pipeline; its tap is covered above and its swipe is UNVERIFIED');
	await openStudioDeck(page);
	const at = await photoAt(page, 0);
	await page.touchscreen.tap(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await glideDone(page);
	const vp = page.viewportSize() ?? { width: 390, height: 844 };
	const mid = { x: vp.width * 0.6, y: vp.height * 0.5 };
	await swipe(page, mid, -vp.width * 0.4, 6); // a left swipe turns to the next photo
	await expect(caption(page)).toHaveText(ALTS[1]);
	await swipe(page, { x: vp.width * 0.3, y: vp.height * 0.5 }, vp.width * 0.4, 6); // right: back
	await expect(caption(page)).toHaveText(ALTS[0]);
	await swipe(page, mid, 4, -vp.height * 0.3); // a vertical move is not a swipe
	await expect(caption(page)).toHaveText(ALTS[0]);
	await expect(slideTitle(page)).toHaveText('First slide');
});

// ── zoom (#2641 P6) ──────────────────────────────────────────────────────────────────────
// The zoom machine is the shared kernel's (`createZoomGesture`, lib/core/present-transport.mjs); the
// opener only feeds it points and paints what it returns. These arms drive the real inputs: a
// trackpad pinch (ctrl + wheel), the keys, a mouse drag, and a two-finger pinch through the
// browser's own touch pipeline.
const SAMPLE_WIDE = fileURLToPath(new URL('../../lib/samples/photo-wide.jpg', import.meta.url));
const imgScale = (page: Page) =>
	page.evaluate(() => {
		const el = document.querySelector('.collage-lightbox img') as HTMLElement;
		const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
		return { scale: m.a, x: m.e, y: m.f };
	});
const zoomPill = (page: Page) => lightbox(page).getByRole('button', { name: /Reset zoom to fit/ });

async function openWide(page: Page) {
	await openStudioDeck(page);
	const at = await photoAt(page, 1);
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await glideDone(page);
}

test('@smoke @crosswidth a trackpad pinch (ctrl + wheel) and the + - 0 keys zoom the open photo; the pill returns it to fit', async ({ page }) => {
	await openWide(page);
	expect((await imgScale(page)).scale).toBe(1);
	await expect(zoomPill(page)).toHaveCount(0);
	const box = (await lightbox(page).locator('img').boundingBox()) as { x: number; y: number; width: number; height: number };
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.keyboard.down('Control');
	await page.mouse.wheel(0, -400);
	await page.keyboard.up('Control');
	await expect.poll(async () => (await imgScale(page)).scale, { timeout: 5000 }).toBeGreaterThan(1.5);
	await expect(zoomPill(page)).toBeVisible();
	await expect(zoomPill(page)).toHaveText(/^\d+%$/);
	// A plain wheel neither zooms nor scrolls what is behind.
	const held = (await imgScale(page)).scale;
	await page.mouse.wheel(0, 300);
	expect((await imgScale(page)).scale).toBeCloseTo(held, 5);
	await page.screenshot({ path: test.info().outputPath(`zoomed-${test.info().project.name}.png`) });
	await zoomPill(page).click();
	await expect.poll(async () => (await imgScale(page)).scale).toBe(1);
	await expect(zoomPill(page)).toHaveCount(0);

	await page.keyboard.press('+');
	await page.keyboard.press('+');
	await expect.poll(async () => (await imgScale(page)).scale).toBeGreaterThan(1.4);
	await page.keyboard.press('-');
	await page.keyboard.press('-');
	await page.keyboard.press('-');
	await expect.poll(async () => (await imgScale(page)).scale).toBe(1);
	await page.keyboard.press('+');
	await page.keyboard.press('0');
	await expect.poll(async () => (await imgScale(page)).scale).toBe(1);
	// Zoom never leaks to the next photo, and a zoomed photo still closes on Escape.
	await page.keyboard.press('+');
	await page.keyboard.press('ArrowRight');
	await expect(caption(page)).toHaveText(ALTS[2]);
	expect((await imgScale(page)).scale).toBe(1);
	await page.keyboard.press('+');
	await page.keyboard.press('Escape');
	await expect(lightbox(page)).toHaveCount(0);
});

test('@smoke a mouse drag pans a zoomed photo, and stays inside the photo\'s own edges', async ({ page }, info) => {
	test.skip(Boolean(info.project.use.hasTouch), 'a touch device has no mouse drag');
	await openWide(page);
	await page.keyboard.press('+');
	await page.keyboard.press('+');
	await page.keyboard.press('+');
	await expect.poll(async () => (await imgScale(page)).scale).toBeGreaterThan(1.9);
	const box = (await lightbox(page).locator('img').boundingBox()) as { x: number; y: number; width: number; height: number };
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	const before = await imgScale(page);
	await page.mouse.move(cx, cy);
	await page.mouse.down();
	await page.mouse.move(cx - 60, cy - 30, { steps: 5 });
	await page.mouse.up();
	const after = await imgScale(page);
	expect(after.scale).toBeCloseTo(before.scale, 5);
	expect(after.x).toBeLessThan(before.x - 20);
	expect(after.y).toBeLessThan(before.y - 10);
	// A pan is bounded: dragging far the other way stops at the photo's own edge (x = 0 at the left).
	await page.mouse.move(cx, cy);
	await page.mouse.down();
	await page.mouse.move(cx + 4000, cy + 4000, { steps: 8 });
	await page.mouse.up();
	const edge = await imgScale(page);
	expect(edge.x).toBeLessThanOrEqual(0.0001);
	expect(edge.y).toBeLessThanOrEqual(0.0001);
	await expect(lightbox(page)).toBeVisible();
});

// #3197: + pressed before the photo has its size was computed against a 0×0 frame, so the photo
// zoomed toward its top-left corner and the open glide ran under the zoomed photo. Hold the photo's
// request until after the presses, so the window is certain instead of a race under load: the keys
// must land once the photo has, about its center, after the glide.
/**
 * Hold the wide photo's request once `start()` is called, until `release()`. The tile fetches the photo for
 * the preview frame first; `no-store` keeps the lightbox's own document from reusing that copy, so its
 * request comes through the route and can be held.
 */
async function holdWidePhoto(page: Page) {
	let release: () => void = () => {};
	const gate = new Promise<void>((r) => {
		release = r;
	});
	let hold = false;
	let held = 0;
	await page.route(/photo-wide\.jpg($|\?)/, async (route) => {
		if (hold) {
			held++;
			await gate;
		}
		await route.fulfill({ path: SAMPLE_WIDE, contentType: 'image/jpeg', headers: { 'cache-control': 'no-store' } });
	});
	return {
		start: () => {
			hold = true;
		},
		held: () => held,
		release: () => release(),
	};
}

test('@smoke + pressed while the photo is still loading zooms it about its center once it lands', async ({ page }) => {
	const photo = await holdWidePhoto(page);
	await openStudioDeck(page);
	photo.start();
	const at = await photoAt(page, 1);
	await page.mouse.click(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await expect.poll(photo.held, { message: 'the lightbox photo request was never held' }).toBeGreaterThan(0);
	const img = lightbox(page).locator('img');
	expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(0);
	await page.keyboard.press('+');
	await page.keyboard.press('+');
	await page.keyboard.press('+');
	expect((await imgScale(page)).scale, 'nothing zooms a photo with no size').toBe(1);
	photo.release();
	await glideDone(page);
	await expect.poll(async () => (await imgScale(page)).scale).toBeGreaterThan(1.9);
	const s = await imgScale(page);
	const v = await img.evaluate((el) => ({ w: (el.parentElement as HTMLElement).offsetWidth, h: (el.parentElement as HTMLElement).offsetHeight }));
	expect(v.w, 'the frame took the photo\'s size').toBeGreaterThan(50);
	// About the center: translate = (1 - scale) × half the frame. Toward the corner it would be 0.
	expect(s.x).toBeCloseTo((v.w / 2) * (1 - s.scale), 0);
	expect(s.y).toBeCloseTo((v.h / 2) * (1 - s.scale), 0);
	await expect(zoomPill(page)).toBeVisible();
});

// #3197, the touch half: a pinch made while the photo is still loading has no photo to aim at, so it zooms
// nothing, and it is still a pinch, so it never turns to the next photo however far the fingers travel.
// Once the photo lands, a pinch zooms as usual.
test('@parity a pinch while the photo is still loading neither zooms nor steps; after it lands a pinch zooms', async ({ page }, info) => {
	test.skip(!info.project.use.hasTouch, 'this project models a device with no touchscreen');
	test.skip(info.project.name.startsWith('webkit'), 'WebKit exposes no CDP touch pipeline: the pinch there is UNVERIFIED');
	const photo = await holdWidePhoto(page);
	await openStudioDeck(page);
	photo.start();
	const at = await photoAt(page, 1);
	await page.touchscreen.tap(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await expect.poll(photo.held, { message: 'the lightbox photo request was never held' }).toBeGreaterThan(0);
	expect(await lightbox(page).locator('img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(0);
	const vp = page.viewportSize() ?? { width: 390, height: 844 };
	const cx = vp.width / 2;
	const cy = vp.height / 2;
	const cdp = await page.context().newCDPSession(page);
	const pt = (x: number, y: number) => ({ x, y, radiusX: 10, radiusY: 10, force: 1 });
	const pinch = async (from: number, to: number) => {
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(cx - from, cy), pt(cx + from, cy)] });
		for (let i = 1; i <= 8; i++) {
			const half = from + ((to - from) * i) / 8;
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(cx - half, cy), pt(cx + half, cy)] });
		}
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	};
	// Each finger travels well past the 45 px swipe threshold.
	const wide = Math.min(vp.width / 2 - 20, 160);
	await pinch(20, wide);
	expect((await imgScale(page)).scale, 'a pinch zooms nothing while the photo has no size').toBe(1);
	await expect(caption(page), 'a pinch before load is not a swipe').toHaveText(ALTS[1]);
	photo.release();
	await glideDone(page);
	expect((await imgScale(page)).scale, 'nothing was queued from the pinch').toBe(1);
	await pinch(20, wide);
	await expect.poll(async () => (await imgScale(page)).scale, { timeout: 5000 }).toBeGreaterThan(1.5);
	await expect(caption(page), 'a pinch after load is not a swipe either').toHaveText(ALTS[1]);
	await cdp.detach();
});

test('@parity a two-finger pinch zooms the open photo and does not step; one finger then pans, not swipes', async ({ page }, info) => {
	test.skip(!info.project.use.hasTouch, 'this project models a device with no touchscreen');
	test.skip(info.project.name.startsWith('webkit'), 'WebKit exposes no CDP touch pipeline: the pinch there is UNVERIFIED');
	await openStudioDeck(page);
	const at = await photoAt(page, 1);
	await page.touchscreen.tap(at.x, at.y);
	await expect(lightbox(page)).toBeVisible({ timeout: 15_000 });
	await glideDone(page);
	const box = (await lightbox(page).locator('img').boundingBox()) as { x: number; y: number; width: number; height: number };
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	const cdp = await page.context().newCDPSession(page);
	const pt = (x: number, y: number) => ({ x, y, radiusX: 10, radiusY: 10, force: 1 });
	const half0 = Math.min(30, box.width / 8);
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(cx - half0, cy), pt(cx + half0, cy)] });
	for (let i = 1; i <= 8; i++) {
		const half = half0 + ((box.width / 3 - half0) * i) / 8;
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(cx - half, cy), pt(cx + half, cy)] });
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect.poll(async () => (await imgScale(page)).scale, { timeout: 5000 }).toBeGreaterThan(1.5);
	await expect(zoomPill(page)).toBeVisible();
	await expect(caption(page), 'a pinch is not a swipe').toHaveText(ALTS[1]);
	const zoomed = await imgScale(page);
	// One finger, zoomed in: a horizontal drag pans and must not turn to the next photo.
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(cx, cy)] });
	for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(cx - (i * box.width) / 10, cy)] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect(caption(page), 'a pan while zoomed is not a swipe').toHaveText(ALTS[1]);
	expect((await imgScale(page)).x).toBeLessThan(zoomed.x - 10);
	await page.screenshot({ path: info.outputPath(`pinch-${info.project.name}.png`) });
	await zoomPill(page).tap();
	await expect.poll(async () => (await imgScale(page)).scale).toBe(1);
	await cdp.detach();
});

// A collage packs only once it has measured its photos (collage.transform.js `stampLive`), and that moves every tile under
// a still mouse with no pointer move and no render the host commits. A hit-test run while the photos were loading kept
// its miss, so the cursor never became `zoom-in` over the photo that then packed under it. A probe caught it on main 7 runs
// in 52 under load; it is the likely cause of :254's flake (1 in 55), which never failed locally (PR #3218).
// Here the photos are held until the mouse is in place, so the hit-test runs before the pack on every run.
test('@smoke @gecko a photo that packs under a still mouse gets the zoom cursor', async ({ page }) => {
	const photosDeck = ['---', 'marp: true', '---', '', '## Words first', '', 'Nothing to measure here.', '', '---', '', '<!-- @meta{layout=collage} -->', '', '## Photos', '', grid].join('\n');
	const holderCursor = () =>
		page.evaluate(() => {
			for (let e = document.querySelector('iframe.live')?.parentElement ?? null; e; e = e.parentElement) if (e.style.cursor) return e.style.cursor;
			return '';
		});
	const toPhotos = async (p: Page) => {
		await setEditorContent(p, photosDeck);
		await p.keyboard.press('Control+Home');
		await expect(slideTitle(p)).toHaveText('Words first', { timeout: 15_000 });
		// Focus leaves the editor, or PageDown scrolls it instead of turning the slide.
		await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await p.keyboard.press('PageDown');
		await expect(slideTitle(p)).toHaveText('Photos', { timeout: 15_000 });
	};
	// Where photo 1 sits once packed, read on a second page with nothing held. The pack is the same on both: same deck,
	// same viewport, same photos.
	const scout = await page.context().newPage();
	await scout.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(scout);
	await toPhotos(scout);
	await expect(livePreview(scout).locator('ul.collage-list[data-collage="packed"]')).toHaveCount(1, { timeout: 30_000 });
	const at = await photoAt(scout, 1);
	await scout.close();

	const photos = routeHolds();
	await page.route('**/samples/photo-*.jpg', async (route) => {
		await photos.hold();
		await route.continue();
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await toPhotos(page);
	await expect(livePreview(page).locator('ul.collage-list[data-collage="measuring"]')).toHaveCount(1, { timeout: 15_000 });
	await photos.held();
	await page.mouse.move(at.x, at.y, { steps: 4 });
	// The hover's hit-test runs in the frame after the last move. Two frames later it has run, and missed: the photos
	// have not packed, so nothing is under the mouse yet. Without this the test could pass on a hit before the pack.
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	expect(await holderCursor()).toBe('');
	photos.releaseAll();
	await expect(livePreview(page).locator('ul.collage-list[data-collage="packed"]')).toHaveCount(1, { timeout: 15_000 });
	await expect.poll(holderCursor, { timeout: 5_000 }).toBe('zoom-in');
	await expect(livePreview(page).locator('.collage-tile[data-host-hover]')).toHaveCount(1);
});
