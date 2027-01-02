import { expect, type Page, test } from '@playwright/test';

// THE KIT'S TWO PHONE SURFACES WITH A FIELD, placed from what you can see (owner, #4421; the owner's iPhone checks,
// 2026-12-21). /proto/sheet/ mounts a plain bottom DRAWER and a DIALOG, each with one text field and nothing from the
// Studio's panel around it, so the kit's own boxes are what is measured.
//
// iOS moves the VISIBLE area, not the page: the keyboard and its accessory bar, Safari's toolbar, and a visible area left
// offset after the keyboard closes all leave `window.innerHeight` where it was. The owner's first check failed on exactly
// those, which a keyboard modelled as "innerHeight minus 336" never showed. So each test sets the visual viewport the way
// Safari reports it (`height`, `offsetTop`) and asserts against that visible area:
//   - the DRAWER is the Studio's phone drawer (ui/sheet.tsx PHONE_DRAWER, proven on a real iPhone): full width on the bottom
//     edge, rounded on top, standing on the keyboard while typing, with room under its last row, the same every time;
//   - the DIALOG is a card centered in the visible area, keyboard up or down, with equal room at both sides.
// A real keyboard cannot be raised here, and neither can the iOS Simulator raise one (engineering/gotchas/
// studio-playground.md). This is WebKit and Chromium with a phone's viewport and touch, NOT an iPhone.

const KEYBOARD = 336;
/** Safari's bottom toolbar over the page, as a visible area this much shorter than the layout viewport. */
const TOOLBAR = 50;
/** The band of page the drawer leaves above itself, the app header's height (ui/sheet.tsx). */
const TOP_BAND = 54;
/** The least room between a box or its field and an edge of the visible area. */
const EDGE = 16;
/** Rounding slack, in CSS pixels. */
const SLACK = 1.5;

type Which = 'sheet' | 'dialog';
const FIELD: Record<Which, string> = { sheet: '[data-proof=field]', dialog: '[data-proof=dialog-field]' };

async function open(page: Page, which: Which, query = '') {
	await page.goto(`/proto/sheet/${query}`);
	const opener = which === 'sheet' ? 'open-sheet' : 'open-dialog';
	// Wait for hydration: the server-rendered button opens nothing until React has taken it over.
	await expect(page.locator(`[data-proof=${opener}][data-ready]`)).toBeVisible();
	await page.locator(`[data-proof=${opener}]`).click();
	await expect(page.locator(`[data-proof=${which}]`)).toBeVisible();
}

/** Set the visible area as Safari reports it, tell its listeners, and wait until the surface's hook has published it.
 *  With nothing covering the page it publishes nothing, and `:root`'s own `100dvh` stands (ui/keyboard-inset.ts). */
async function setVisible(page: Page, { cut = 0, offsetTop = 0 }: { cut?: number; offsetTop?: number }) {
	const height = await page.evaluate(
		({ cut, offsetTop }) => {
			const vv = window.visualViewport;
			if (!vv) throw new Error('no visualViewport');
			const h = window.innerHeight - cut;
			Object.defineProperty(vv, 'height', { configurable: true, get: () => h });
			Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => offsetTop });
			vv.dispatchEvent(new Event('resize'));
			vv.dispatchEvent(new Event('scroll'));
			return h;
		},
		{ cut, offsetTop },
	);
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vvh').trim())).toBe(cut || offsetTop ? `${height}px` : '100dvh');
}

type Box = { top: number; bottom: number; left: number; right: number };
const box = (page: Page, sel: string): Promise<Box> =>
	page.locator(sel).evaluate((el) => {
		const r = el.getBoundingClientRect();
		return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
	});
type Visible = { top: number; bottom: number; width: number };
/** The visible area in layout coordinates, from the same visual viewport the page reads. */
const visible = (page: Page): Promise<Visible> =>
	page.evaluate(() => {
		// Read through `visualViewport` by name: its own offset, not an element's (the offset-geometry gate skips it).
		const top = window.visualViewport?.offsetTop ?? 0;
		return { top, bottom: top + (window.visualViewport?.height ?? window.innerHeight), width: window.innerWidth };
	});

/** Wait until the surface has finished moving (its slide-in and any glide: every animation and transition on the box has
 *  ended) and stands where `ok` says, then return its box. A single read that happens to match can land before the
 *  slide-in's transition has started, with the rest of the box still below the edge. */
async function settled(page: Page, which: Which, ok: (b: Box, v: Visible) => boolean): Promise<Box> {
	const sel = `[data-proof=${which}]`;
	await expect
		.poll(
			async () => {
				await page.locator(sel).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined))));
				return ok(await box(page, sel), await visible(page));
			},
			{ timeout: 5000 },
		)
		.toBe(true);
	return box(page, sel);
}

const onBottom = (b: Box, v: Visible) => Math.abs(b.bottom - v.bottom) <= SLACK;
const fullWidth = (b: Box, v: Visible) => Math.abs(b.left) <= SLACK && Math.abs(b.right - v.width) <= SLACK;
const centered = (b: Box, v: Visible) => Math.abs(b.top - v.top - (v.bottom - b.bottom)) <= SLACK * 2;

test.describe('the kit drawer on a phone @mobile @webkit-phone', () => {
	const layoutBottom = (page: Page) => page.evaluate(() => window.innerHeight);
	const onLayoutBottom = async (page: Page) => {
		const h = await layoutBottom(page);
		return (b: Box) => Math.abs(b.bottom - h) <= SLACK;
	};

	test('at rest: the Studio drawer, full width on the bottom edge, rounded on top, a band of the page above it', async ({ page }) => {
		// No field focused: with a mouse the drawer otherwise focuses its field as it opens.
		await open(page, 'sheet', '?tall&nofocus');
		await expect(page.locator(FIELD.sheet)).not.toBeFocused();
		const sheet = await settled(page, 'sheet', await onLayoutBottom(page));
		const v = await visible(page);
		expect(fullWidth(sheet, v)).toBe(true);
		expect(sheet.top).toBeGreaterThanOrEqual(TOP_BAND - SLACK);
		expect(await page.locator('[data-proof=sheet]').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
		// The Studio drawer's shape (ui/sheet.tsx PHONE_DRAWER): rounded top corners, square bottom ones.
		const radius = await page.locator('[data-proof=sheet]').evaluate((el) => {
			const cs = getComputedStyle(el);
			return { top: parseFloat(cs.borderTopLeftRadius), bottom: parseFloat(cs.borderBottomLeftRadius) };
		});
		expect(radius.top).toBeGreaterThan(8);
		expect(radius.bottom).toBe(0);
	});

	test('at rest: its last row keeps room above the bottom edge', async ({ page }) => {
		await open(page, 'sheet', '?nofocus');
		await settled(page, 'sheet', await onLayoutBottom(page));
		const field = await box(page, FIELD.sheet);
		expect((await layoutBottom(page)) - field.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
	});

	test('while typing: stands on the keyboard, full width, with room under the field', async ({ page }) => {
		await open(page, 'sheet');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.sheet).click();
		await expect(page.locator(FIELD.sheet)).toBeFocused();
		const sheet = await settled(page, 'sheet', onBottom);
		const v = await visible(page);
		expect(fullWidth(sheet, v)).toBe(true);
		const field = await box(page, FIELD.sheet);
		expect(v.bottom - field.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
		// It hugs its content rather than stretching to the top.
		expect(sheet.bottom - field.bottom).toBeLessThanOrEqual(EDGE + SLACK);
	});

	test('while typing: a drawer taller than the visible area keeps its top on screen and scrolls inside', async ({ page }) => {
		await open(page, 'sheet', '?tall');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.sheet).click();
		const sheet = await settled(page, 'sheet', onBottom);
		const v = await visible(page);
		expect(sheet.top, 'the title and the close button stay in view').toBeGreaterThanOrEqual(v.top - SLACK);
		expect(await page.locator('[data-proof=sheet]').evaluate((el) => el.scrollHeight > el.clientHeight), 'witness: it is taller than its box').toBe(true);
	});

	test('the same place every time: opened again with the keyboard up, it lands where it did the first time', async ({ page }) => {
		await open(page, 'sheet');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.sheet).click();
		const first = await settled(page, 'sheet', onBottom);
		// Close it, let the keyboard go, open it again and type again.
		await page.keyboard.press('Escape');
		await expect(page.locator('[data-proof=sheet]')).toHaveCount(0);
		// The keyboard goes with it. Nothing is open to publish the visible area, so set it without waiting for that.
		await page.evaluate(() => {
			const vv = window.visualViewport as VisualViewport;
			Object.defineProperty(vv, 'height', { configurable: true, get: () => window.innerHeight });
			vv.dispatchEvent(new Event('resize'));
		});
		await page.locator('[data-proof=open-sheet]').click();
		await expect(page.locator('[data-proof=sheet]')).toBeVisible();
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.sheet).click();
		const second = await settled(page, 'sheet', onBottom);
		expect(Math.abs(second.top - first.top)).toBeLessThanOrEqual(SLACK);
		expect(Math.abs(second.bottom - first.bottom)).toBeLessThanOrEqual(SLACK);
	});

	test('when the keyboard closes it goes back down to the bottom edge, still full width', async ({ page }) => {
		await open(page, 'sheet');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.sheet).click();
		await settled(page, 'sheet', onBottom);
		await setVisible(page, {});
		let sheet = await settled(page, 'sheet', await onLayoutBottom(page));
		expect(fullWidth(sheet, await visible(page))).toBe(true);
		await page.locator(FIELD.sheet).blur();
		sheet = await settled(page, 'sheet', await onLayoutBottom(page));
		expect(fullWidth(sheet, await visible(page))).toBe(true);
	});
});

// AS A REAL IPHONE REPORTS IT (the owner's recording, 2026-12-22): when iOS slides the view down to a field, it takes the
// slide off `innerHeight` too, while a fixed element keeps its place in the whole page. Read from innerHeight, the drawer
// sat that far too low: Send went behind the keyboard's bar, then behind the keyboard.
test('iOS slides the view to a field: the drawer still stands on the keyboard @mobile @webkit-phone', async ({ page }) => {
	await open(page, 'sheet');
	await page.locator(FIELD.sheet).click();
	for (const slide of [0, 54, 182]) {
		await page.evaluate((slide) => {
			const page = document.documentElement.clientHeight;
			Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => page - slide });
		}, slide);
		const visible = await page.evaluate(
			({ slide, keyboard }) => {
				const vv = window.visualViewport;
				if (!vv) throw new Error('no visualViewport');
				const height = document.documentElement.clientHeight - keyboard;
				Object.defineProperty(vv, 'height', { configurable: true, get: () => height });
				Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => slide });
				vv.dispatchEvent(new Event('scroll'));
				return { top: slide, bottom: slide + height, width: 0 };
			},
			{ slide, keyboard: KEYBOARD },
		);
		await expect.poll(async () => Math.abs((await box(page, '[data-proof=sheet]')).bottom - visible.bottom), { message: `slid ${slide}px` }).toBeLessThanOrEqual(SLACK);
		expect((await box(page, FIELD.sheet)).bottom).toBeLessThanOrEqual(visible.bottom - EDGE + SLACK);
	}
});

test.describe('the kit dialog on a phone @mobile @webkit-phone', () => {
	test('a card centered in the window, with equal room at both sides', async ({ page }) => {
		await open(page, 'dialog');
		const dialog = await settled(page, 'dialog', centered);
		const v = await visible(page);
		expect(dialog.left).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(Math.abs(dialog.left - (v.width - dialog.right))).toBeLessThanOrEqual(SLACK);
	});

	test('while typing: centered in the space above the keyboard, the field clear of it', async ({ page }) => {
		await open(page, 'dialog');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.dialog).click();
		await expect(page.locator(FIELD.dialog)).toBeFocused();
		const dialog = await settled(page, 'dialog', centered);
		const v = await visible(page);
		expect(dialog.top - v.top).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(v.bottom - dialog.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(Math.abs(dialog.left - (v.width - dialog.right))).toBeLessThanOrEqual(SLACK);
		expect(v.bottom - (await box(page, FIELD.dialog)).bottom).toBeGreaterThanOrEqual(EDGE * 2 - SLACK);
	});

	test('when the keyboard closes it glides back to the middle, and follows a visible area that moved', async ({ page }) => {
		await open(page, 'dialog');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.dialog).click();
		await settled(page, 'dialog', centered);
		await setVisible(page, { cut: TOOLBAR });
		await settled(page, 'dialog', centered);
		await setVisible(page, { cut: TOOLBAR + 80, offsetTop: 80 });
		const dialog = await settled(page, 'dialog', centered);
		const v = await visible(page);
		expect(dialog.top).toBeGreaterThanOrEqual(v.top + EDGE - SLACK);
		expect(dialog.bottom).toBeLessThanOrEqual(v.bottom - EDGE + SLACK);
	});
});

// THE PAGE BEHIND HOLDS STILL, AND NOTHING RAISES THE KEYBOARD BUT A TAP (the owner's fourth iPhone check, 2026-12-21). On
// an ordinary scrolling page (/proto/sheet-page/) iOS scrolls the document when a field in a drawer or dialog takes focus
// (1826 to 2198 on the owner's iPhone), and leaves it there. The kit stops the scroll a tap makes (below), puts the page
// back on close if something else moved it, and opens without focusing a field (ui/touch-overlay.ts `useTouchHold`,
// ui/focus-return.ts `focusBoxOverField`). It never pins the page: that blanked the owner's screen on the first tap. Touch only:
// on a mouse both leave the page and Radix's focus alone, so these run in the touch project (`@webkit-phone`).
test.describe('a drawer and a dialog over a scrolling page @webkit-phone', () => {
	const rowTop = (page: Page) => page.locator('[data-proof-row]').nth(20).evaluate((el) => el.getBoundingClientRect().top);

	for (const which of ['sheet', 'dialog'] as const) {
		test(`the ${which === 'sheet' ? 'drawer' : 'dialog'} leaves the page in place, covers it, and puts it back on close`, async ({ page }) => {
			await page.goto('/proto/sheet-page/');
			const opener = which === 'sheet' ? 'open-sheet' : 'open-dialog';
			await expect(page.locator(`[data-proof=${opener}][data-ready]`)).toBeVisible();
			await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
			await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
			const before = await rowTop(page);
			await page.locator(`[data-proof=${opener}]`).tap();
			await expect(page.locator(`[data-proof=${which}]`)).toBeVisible();
			// Nothing is focused but the surface itself: the keyboard waits for a tap on the field.
			await expect(page.locator(FIELD[which])).not.toBeFocused();
			await page.locator(FIELD[which]).tap();
			await expect(page.locator(FIELD[which])).toBeFocused();
			// The tap left the page where it was, scroll and all: a pinned page reads scroll 0.
			expect(await page.evaluate(() => window.scrollY)).toBe(600);
			expect(Math.abs((await rowTop(page)) - before)).toBeLessThanOrEqual(SLACK);
			// Something else moves it: iOS does when the keyboard's arrows go to the next field.
			await page.evaluate(() => window.scrollTo({ top: 1200, behavior: 'instant' }));
			// The scrim covers the whole window.
			const scrim = await page.locator(which === 'sheet' ? '[data-slot=sheet-overlay]' : '[data-slot=dialog-overlay]').evaluate((el) => {
				const r = el.getBoundingClientRect();
				return { top: r.top, bottom: r.bottom, h: window.innerHeight };
			});
			expect(scrim.top).toBeLessThanOrEqual(0);
			expect(scrim.bottom).toBeGreaterThanOrEqual(scrim.h);
			// Closed, the page is back where it was.
			await page.keyboard.press('Escape');
			await expect(page.locator(`[data-proof=${which}]`)).toHaveCount(0);
			await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
			expect(Math.abs((await rowTop(page)) - before)).toBeLessThanOrEqual(SLACK);
		});
	}
});

// NO JUMP BETWEEN FIELDS. iOS slides the view to center a field that takes focus, and the drawer jumped 67px and glided back
// (the owner's recording, 2026-12-22). WebKit's iOS code skips that for a focus made with `preventScroll`: with the keyboard
// up it keeps the FIRST focus of a tap, with it down the LAST, so both have to carry it. No desktop engine slides, so this
// reads the calls iOS decides from; the slide itself is only seen on an iPhone.
for (const which of ['sheet', 'dialog'] as const) {
	test(`a tapped field in the ${which === 'sheet' ? 'drawer' : 'dialog'} asks iOS not to slide the view, and the tap places the caret @webkit-phone`, async ({ page }) => {
		await page.goto('/proto/sheet-page/');
		await page.locator(`[data-proof=open-${which}][data-ready]`).tap();
		const field = page.locator(FIELD[which]);
		await expect(field).toBeVisible();
		await field.evaluate((el: HTMLInputElement) => {
			el.value = 'iiiiiiiiii';
			el.setSelectionRange(10, 10);
			const log: string[] = [];
			(window as unknown as { focusLog: string[] }).focusLog = log;
			const focus = el.focus.bind(el);
			let during = '';
			for (const type of ['mousedown', 'click']) window.addEventListener(type, () => { during = type; }, true);
			el.focus = (options) => {
				log.push(`${during} ${options?.preventScroll === true}`);
				focus(options);
			};
		});
		// The hold loads on demand: tap until it has seen one.
		const box = (await field.boundingBox()) as { height: number };
		await expect(async () => {
			await field.evaluate((el: HTMLElement) => { el.blur(); (window as unknown as { focusLog: string[] }).focusLog.length = 0; });
			await field.tap({ position: { x: 16, y: box.height / 2 } });
			expect(await page.evaluate(() => (window as unknown as { focusLog: string[] }).focusLog)).toEqual(['mousedown true', 'click true']);
		}).toPass({ timeout: 5000 });
		await expect(field).toBeFocused();
		expect(await field.evaluate((el: HTMLInputElement) => el.selectionStart)).toBeLessThan(5);
	});
}

// NO PAGE BETWEEN THE DRAWER AND THE KEYBOARD. iOS draws the keyboard's own bar on a clear strip under the visible area, and
// the page's text showed through it (the owner's recordings, 2026-12-22). The strip under the drawer is one flat color.
test('while typing, the strip under the drawer hides the page @webkit-phone', async ({ page }) => {
	await page.goto('/proto/sheet-page/');
	await expect(page.locator('[data-proof=open-sheet][data-ready]')).toBeVisible();
	await page.locator('[data-proof=open-sheet]').tap();
	await setVisible(page, { cut: KEYBOARD });
	const colors = async (lift: number) => {
		const { bottom, right } = await box(page, '[data-proof=sheet]');
		const shot = await page.screenshot({ clip: { x: 0, y: bottom + 2 - lift, width: right, height: lift ? lift - 4 : KEYBOARD - 4 } });
		return page.evaluate(async (src) => {
			const img = new Image();
			img.src = src;
			await img.decode();
			const canvas = document.createElement('canvas');
			canvas.width = img.width;
			canvas.height = img.height;
			const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
			ctx.drawImage(img, 0, 0);
			return [...new Set(new Uint32Array(ctx.getImageData(0, 0, img.width, img.height).data.buffer))];
		}, `data:image/png;base64,${shot.toString('base64')}`);
	};
	await page.locator(FIELD.sheet).tap();
	await settled(page, 'sheet', onBottom);
	const under = await colors(0);
	expect(under).toHaveLength(1);
	expect(under, "the drawer's own color").toEqual(await colors(10)); // its empty last rows, under the field's ring
});

// NO RING AROUND THE SURFACE. The box takes focus on open, and the site's outline drew a blue frame around the whole drawer
// and dialog (seen in the iOS Simulator, 2026-12-22). A script's click opens it, so the browser counts the focus as
// `:focus-visible`, the state that drew the frame; the test checks that state holds, or it would prove nothing.
test.describe('a kit surface focused on open @webkit-phone', () => {
	for (const which of ['sheet', 'dialog'] as const) {
		test(`the ${which === 'sheet' ? 'drawer' : 'dialog'} draws no ring around itself`, async ({ page }) => {
			await page.goto('/proto/sheet/');
			const opener = page.locator(`[data-proof=${which === 'sheet' ? 'open-sheet' : 'open-dialog'}][data-ready]`);
			await opener.evaluate((el) => (el as HTMLElement).click());
			const surface = page.locator(`[data-proof=${which}]`);
			await expect(surface).toBeFocused();
			expect(await surface.evaluate((el) => ({ visible: el.matches(':focus-visible'), outline: getComputedStyle(el).outlineStyle }))).toEqual({ visible: true, outline: 'none' });
		});
	}
});

// ONE FOCUS RING: the kit field draws its own, and the site's global outline no longer draws a second one around it.
test.describe('a focused kit field @mobile @webkit-phone', () => {
	for (const which of ['sheet', 'dialog'] as const) {
		test(`in the ${which === 'sheet' ? 'drawer' : 'dialog'} draws one ring`, async ({ page }) => {
			await open(page, which);
			const field = page.locator(FIELD[which]);
			const shadow = () => field.evaluate((el) => getComputedStyle(el).boxShadow);
			// The field has a small shadow at rest, so "it has a shadow" would pass with no ring at all: compare the two.
			// With a mouse (the `mobile` project) the field already has focus on open, so let it go first; its shadow transitions.
			await field.evaluate((el: HTMLElement) => el.blur());
			await field.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined))));
			const atRest = await shadow();
			await field.click();
			await expect(field).toBeFocused();
			await expect.poll(shadow, { message: 'focus draws the ring' }).not.toBe(atRest);
			expect(await field.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
		});
	}
});

// HIGH-CONTRAST MODE removes every box-shadow, and the kit field's ring is one: there the outline has to be the focus mark.
test('a focused kit field keeps a focus mark in high-contrast mode @mobile', async ({ page }) => {
	await page.emulateMedia({ forcedColors: 'active' });
	await open(page, 'dialog');
	await page.locator(FIELD.dialog).click();
	const style = await page.locator(FIELD.dialog).evaluate((el) => {
		const cs = getComputedStyle(el);
		return { outline: cs.outlineStyle, width: Number.parseFloat(cs.outlineWidth), shadow: cs.boxShadow };
	});
	expect(style.shadow, 'witness: this mode removed the ring').toBe('none');
	expect(style.outline).toBe('solid');
	expect(style.width).toBeGreaterThan(0);
});

// PINCH ZOOM IS NOT A KEYBOARD. Both shrink `visualViewport.height`, so a person who zoomed in to read a dialog got a
// shorter, scrolling one that moved as they panned (the code review of #4421). A real page zoom, through Chrome's protocol.
test('zooming the page leaves an open dialog its size and place @mobile', async ({ page }) => {
	await open(page, 'dialog');
	const before = await settled(page, 'dialog', centered);
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 3 });
	await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBeCloseTo(3, 1);
	// Published on the viewport's own event: tell the listeners once more, so the read below cannot come before it.
	await page.evaluate(() => window.visualViewport?.dispatchEvent(new Event('resize')));
	const after = await settled(page, 'dialog', () => true);
	expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(SLACK);
	expect(Math.abs(after.bottom - before.bottom)).toBeLessThanOrEqual(SLACK);
});
