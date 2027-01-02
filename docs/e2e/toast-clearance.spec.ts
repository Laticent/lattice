import { type Browser, expect, type Page } from '@playwright/test';
import { NOTIFY_ACTION_EVENT } from '../src/lib/notify';
import { revealComposeStack } from './quick-scroll-reveal';
import { RENDER_NOTICES } from './storage-pin';
import { CHROME, gotoStudio, openSection, test } from './studio-fixture';

// A TOAST NEVER COVERS A CONTROL (owner, 2026-12-18: "the toast position should be bottom right like vscode on desktop
// and tablet. on phone/mobile the toast should be bottom center or bottom left. maybe we lift the new slide button
// higher so the toast doesn't cover it"). ui/sonner.tsx (5) places the toaster; studio/toast-lift.ts lifts it over the
// slide strip, every floating New slide door and the keyboard; QuickScroll steps clear of a toast.
//
// Every frame counts, not only the settled one: the toast slides in from below for 400 ms, and a box that crossed a
// control halfway would take a tap aimed at it. So the page samples every box on every animation frame from the raise
// until the toast has been still for 10 frames, and the test reads the whole film.
//
// Failing arms (2026-12-18, desktop project): against main's toaster, 1440 and 820 fail (the slide-in sweeps the New
// slide door for 8 to 10 frames) and 390 fails its place (the toast sat at the top). With the phone toast at the bottom
// but main's NewSlideButton and QuickScroll, the edit-pane door and the quick-scroll stack are both covered.

type Box = { left: number; top: number; right: number; bottom: number };
// `sheet`: where an open sheet's content ends (its bottom less its padding), read in the same frame as the toasts, so a
// toast that has left by the time the film is read cannot skew the room check.
type Frame = { toasts: Box[]; controls: { name: string; box: Box }[]; sheet: number | null };

const SIZES = [
	{ name: 'desktop', width: 1440, height: 900, phone: false },
	{ name: 'tablet', width: 820, height: 1180, phone: false },
	{ name: 'phone', width: 390, height: 844, phone: true },
] as const;

async function open(browser: Browser, size: (typeof SIZES)[number]): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, storageState: RENDER_NOTICES, hasTouch: size.phone, isMobile: size.phone });
	const page = await ctx.newPage();
	await gotoStudio(page);
	return page;
}

/** Raise an Undo toast (or, with `message` null, raise nothing) and film every box, frame by frame, until the toast has
 *  held still for 10 frames. The toast stays until the test ends: these tests measure where it stands, not how long it
 *  stays, and on a loaded runner its 6 s `ACTION_DURATION` (docs/src/lib/notify.ts) ran out before filming settled. */
async function film(page: Page, message: string | null): Promise<Frame[]> {
	return page.evaluate(
		({ type, message }) =>
			new Promise<Frame[]>((done, fail) => {
				const frames: Frame[] = [];
				const box = (el: Element): Box | null => {
					const r = el.getBoundingClientRect();
					const s = getComputedStyle(el);
					return r.width && r.height && s.visibility !== 'hidden' && s.display !== 'none' ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
				};
				// What of a control can take a tap: its box, cut to every scroller around it. A sheet row scrolled past the
				// sheet's bottom edge is not on screen, however far down its box reaches.
				const tappable = (el: Element): Box | null => {
					let b = box(el);
					for (let p = el.parentElement; b && p; p = p.parentElement) {
						if (getComputedStyle(p).overflowY === 'visible') continue;
						const r = p.getBoundingClientRect();
						b = { left: Math.max(b.left, r.left), top: Math.max(b.top, r.top), right: Math.min(b.right, r.right), bottom: Math.min(b.bottom, r.bottom) };
						if (b.right <= b.left || b.bottom <= b.top) b = null;
					}
					return b;
				};
				const controls = () => {
					const out: { name: string; box: Box }[] = [];
					for (const el of document.querySelectorAll('[data-new-slide=fab]')) {
						const b = box(el);
						if (b) out.push({ name: 'New slide', box: b });
					}
					// An open modal's own buttons: Present's bars and dock, a sheet's rows.
					for (const el of document.querySelectorAll('[role="dialog"][aria-modal="true"] button, [data-slot="persistent-surface-box"][role="dialog"] button, [data-slot="sheet-content"][data-state="open"] button')) {
						const b = tappable(el);
						if (b) out.push({ name: `dialog button "${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 24)}"`, box: b });
					}
					for (const el of document.querySelectorAll('#pg-walk button')) {
						const b = box(el);
						if (b) out.push({ name: `walk bar ${el.textContent?.trim()}`, box: b });
					}
					for (const el of document.querySelectorAll('[data-slot=quick-scroll][data-state=shown]')) {
						const b = box(el);
						if (b) out.push({ name: `quick scroll ${el.getAttribute('data-dir')}`, box: b });
					}
					return out;
				};
				let still = 0;
				let last = '';
				const tick = () => {
					const toasts = [...document.querySelectorAll('[data-sonner-toast]')].map(box).filter((b): b is Box => !!b);
					const open = document.querySelector('[data-slot="persistent-surface-box"][data-state="open"], [data-slot="sheet-content"][data-state="open"]');
					const sheet = open ? open.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(open).paddingBottom) : null;
					frames.push({ toasts, controls: controls(), sheet });
					const sig = JSON.stringify(toasts);
					still = toasts.length && sig === last ? still + 1 : 0;
					last = sig;
					if (still >= 10) return done(frames);
					if (frames.length > 600) return fail(new Error(`the toast never settled: ${sig}`));
					requestAnimationFrame(tick);
				};
				if (message) window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message, opts: { label: 'Undo', onClick: () => {}, duration: Number.POSITIVE_INFINITY } } }));
				requestAnimationFrame(tick);
			}),
		{ type: NOTIFY_ACTION_EVENT, message },
	);
}

/** The words of the toasts a reader can see now. */
const shownToasts = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast][data-removed=false]')].filter((t) => getComputedStyle(t).opacity === '1').map((t) => t.textContent));

const hit = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function expectClear(frames: Frame[], where: string) {
	const crossings = frames.flatMap((f, i) => f.toasts.flatMap((t) => f.controls.filter((c) => hit(t, c.box)).map((c) => `frame ${i}: the toast covers ${c.name}`)));
	expect(crossings, `${where}: no frame has a toast over a control`).toEqual([]);
	expect(frames.at(-1)?.controls.length, `${where}: a control was on screen to cover`).toBeGreaterThan(0);
}

for (const size of SIZES) {
	test(`${size.phone ? '@crosswidth @webkit-phone @gecko ' : '@crosswidth @webkit-tablet @gecko '}${size.name} (${size.width}px): the toast sits ${size.phone ? 'bottom-center' : 'bottom-right'} and never covers the New slide door`, async ({ browser }, testInfo) => {
		const page = await open(browser, size);
		if (size.phone) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
		await expect(page.locator('[data-new-slide=fab]').first()).toBeVisible();
		const frames = await film(page, 'Slide deleted');
		await page.screenshot({ path: testInfo.outputPath(`toast-${size.width}.png`) });
		expectClear(frames, `${size.width}px`);
		// The place: the settled toast's bottom edge in the bottom third, and its center at the right (or, at full width
		// on a phone, the middle).
		const t = frames.at(-1)?.toasts[0] as Box;
		expect(t.bottom, 'at the bottom').toBeGreaterThan(size.height * (2 / 3));
		const mid = (t.left + t.right) / 2;
		if (size.phone) expect(Math.abs(mid - size.width / 2), 'centered').toBeLessThan(2);
		else expect(mid, 'at the right').toBeGreaterThan(size.width / 2);
		await page.context().close();
	});
}

test('@crosswidth @webkit-phone @gecko phone (390px): on the edit pane the toast rises over the floating New slide door', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	await page.getByRole('button', { name: 'Markdown source' }).first().click();
	await expect(page.locator('[data-new-slide=fab]').first()).toBeVisible();
	const frames = await film(page, 'Slide deleted');
	await page.screenshot({ path: testInfo.outputPath('toast-390-edit.png') });
	expectClear(frames, '390px edit pane');
	await page.context().close();
});

test('@crosswidth @webkit-phone @gecko phone (390px): Compose\'s quick-scroll stack and a toast never cross', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	// A pointer on the stack holds it up (QuickScroll `engage`), as a reader's would: without it the stack hides after
	// 1.5 s idle, and under load that came before the toast (HARD RULE #32: a signal, not a race). The page sends the
	// `pointerover` an arriving pointer sends, from the observer that sees the stack show, so it lands before the 1.5 s
	// timer can run. Not `locator.hover()`: in this hasTouch + isMobile context Firefox sends a mouse move no pointer
	// events, so `engage` never ran on gecko.
	await page.evaluate(() => {
		const sel = '[data-slot=quick-scroll][data-dir=bottom][data-state=shown]';
		const hold = () => {
			const el = document.querySelector(sel);
			if (!el) return false;
			el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', isPrimary: true }));
			return true;
		};
		if (hold()) return;
		const mo = new MutationObserver(() => hold() && mo.disconnect());
		mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
	});
	await revealComposeStack(page);
	await expect(page.locator('[data-slot=quick-scroll][data-dir=bottom]')).toHaveAttribute('data-state', 'shown');
	const frames = await film(page, 'Slide deleted');
	await page.screenshot({ path: testInfo.outputPath('toast-390-quick-scroll.png') });
	expectClear(frames, '390px Compose');
	// The stack hides 1.5 s after the last scroll (IDLE_MS), which can land before the toast has settled; what counts
	// is that the two were on screen together, and the film above found no frame where they crossed.
	expect(frames.some((f) => f.toasts.length > 0 && f.controls.some((c) => c.name.startsWith('quick scroll'))), 'the stack and the toast were up together').toBe(true);
	await page.context().close();
});

// With the keyboard up, a phone's toast stands top-center (owner, 2026-12-19, event bf13810e: "in situations where the
// keyboard has been raised toast should be shown top center on mobile phones"), under the top of the VISIBLE area: iOS
// scrolls it down under the keyboard while a fixed element stays on the layout viewport, so the top offset adds
// `visualViewport.offsetTop` (ui/keyboard-inset.ts `useKeyboardInset`). Chromium has no software keyboard and never
// scrolls the visual viewport, so both are set by hand: a 336 px keyboard (508 px left) scrolled 200 px down. Focus
// leaving the field puts the toaster back at the bottom.
//
// Failing arms (2026-12-19): the previous head (a lift over the keyboard, no top place) never publishes the visible
// area's top, and the wait for it fails; with `--vv-top` held at 0 the toast's top sits at 16, above the visible
// area.
test('@crosswidth @webkit-phone @gecko phone (390px): with the keyboard up the toast stands top-center in the visible area', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	await page.getByRole('button', { name: /^Compose/ }).first().click();
	const editor = page.locator('.cs-host .ProseMirror');
	await expect(editor).toBeVisible();
	await editor.click();
	await expect(editor).toBeFocused();
	const scrolled = 200;
	await page.evaluate((top) => {
		const vv = window.visualViewport as VisualViewport;
		Object.defineProperty(vv, 'height', { configurable: true, get: () => 508 });
		Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => top });
		vv.dispatchEvent(new Event('resize'));
	}, scrolled);
	// The toaster reads focus a task after `focusin`, then the visible area: wait for its reading, not a time.
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vv-top').trim()), { message: 'the toaster has read the visible area' }).toBe(`${scrolled}px`);
	const frames = await film(page, 'Pasted as formatting');
	await page.screenshot({ path: testInfo.outputPath('toast-390-compose-keyboard.png') });
	const t = frames.at(-1)?.toasts[0] as Box;
	expect(Math.abs(t.top - (scrolled + 16)), 'the toast stands 16 px under the top of the visible area').toBeLessThanOrEqual(1);
	expect(Math.abs((t.left + t.right) / 2 - 195), 'centered').toBeLessThan(2);
	// Typing ends: the toaster goes back to the bottom.
	await editor.evaluate((el) => (el as HTMLElement).blur());
	await expect.poll(() => page.evaluate(() => document.querySelector('section[aria-label^="Notifications"] [data-sonner-toaster]')?.getAttribute('data-y-position')), { message: 'the toaster is back at the bottom' }).toBe('bottom');
	await page.context().close();
});

/** The Studio on an upright phone that says it is turned by `angle` once it is held sideways. Firefox has no phone mode. */
async function phoneThatTurns(browser: Browser, angle: number) {
	const ctx = await browser.newContext({ viewport: { width: 402, height: 714 }, storageState: RENDER_NOTICES, hasTouch: true, ...(browser.browserType().name() !== 'firefox' && { isMobile: true }) });
	const page = await ctx.newPage();
	await page.addInitScript((a) => Object.defineProperty(screen, 'orientation', { configurable: true, value: { angle: a } }), angle);
	await gotoStudio(page);
	return { ctx, page };
}

// A phone held sideways is wider than 600 px, so its toast kept the desktop's corner, all of it under the keys, and was gone
// with its Undo after 6 s (#4833). The sizes are the iPhone 17 Pro Simulator's picture (iOS 26.5, run 52873589241): 874 x 292
// px of page, 85 of them above the keys, and Safari's own bar over x 132 to 742 of those. Safari takes the bar out of the
// visible height, so the page reads 16 px, and nothing says where the bar's ends are: they are written down here. `main` fails: the toast's top is below the 85 px.
for (const turn of [
	{ name: 'camera at the left', angle: 90, side: 'right' },
	{ name: 'camera at the right', angle: 270, side: 'left' },
] as const) {
	test(`@crosswidth @webkit-phone @gecko phone held sideways, ${turn.name}: with the keyboard up the whole toast can be seen, beside Safari's bar`, async ({ browser }, testInfo) => {
		const { ctx, page } = await phoneThatTurns(browser, turn.angle);
		// Sideways the Studio only shows the deck, so the panel is opened upright, and then the phone is turned.
		await page.getByRole('button', { name: /^New slide$/ }).first().click();
		await page.getByRole('button', { name: /^New slide after$/ }).first().click();
		const field = page.locator('[data-slot="sheet-content"] input:visible, [data-slot="persistent-surface-box"] input:visible').first();
		await expect(field).toBeVisible();
		await page.setViewportSize({ width: 874, height: 292 });
		await field.focus();
		// The field has focus and no keyboard covers the page, as with a hardware keyboard: the toast keeps its corner.
		const corner = (await film(page, 'Slide deleted.')).at(-1)?.toasts[0] as Box;
		expect(corner.bottom, 'no keyboard on screen: the bottom corner').toBeGreaterThan(200);
		// iOS has slid the view as far as it goes at the second angle: the toast goes along.
		const slid = turn.angle === 270 ? 276 : 0;
		await page.evaluate((top) => {
			const vv = window.visualViewport as VisualViewport;
			Object.defineProperty(vv, 'height', { configurable: true, get: () => 16 });
			Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => top });
			vv.dispatchEvent(new Event('resize'));
		}, slid);
		await expect.poll(() => page.evaluate(() => document.querySelector('[data-sonner-toast]')?.getAttribute('data-y-position')), { message: 'the toast up already moves too' }).toBe('top');
		for (const message of ['Slide deleted.', 'Version from 12:04 restored, with every slide in it.']) {
			const t = (await film(page, message)).at(-1)?.toasts[0] as Box;
			await page.screenshot({ path: testInfo.outputPath(`toast-sideways-${turn.side}-${message.length}.png`) });
			expect(t.top, message).toBeGreaterThanOrEqual(slid);
			expect(t.bottom, `${message}: all of it above the keys`).toBeLessThanOrEqual(slid + 85);
			if (turn.side === 'right') expect(t.left, `${message}: beside the bar`).toBeGreaterThanOrEqual(742);
			else expect(t.right, `${message}: beside the bar`).toBeLessThanOrEqual(132);
			const undo = await page.locator('[data-sonner-toast] [data-button]').first().boundingBox();
			expect((undo?.y ?? 99) + (undo?.height ?? 99), `${message}: Undo in full`).toBeLessThanOrEqual(t.bottom);
			expect(undo?.height, `${message}: Undo keeps its size`).toBeGreaterThanOrEqual(24);
			// Only what is visible takes a touch. Undo under the words could be seen, and a finger on it did nothing (Simulator, run 53281840800).
			expect((undo?.y ?? 99) + (undo?.height ?? 99) / 2, `${message}: the middle of Undo is in the 16 px`).toBeLessThan(slid + 16);
			// What is open under it makes room, or the notice would take the taps of what stands there.
			await expect.poll(async () => {
				const f = await field.boundingBox();
				return f && (turn.side === 'right' ? f.x + f.width <= t.left : f.x >= t.right);
			}, { message: `${message}: the field ends beside the notice` }).toBe(true);
			const dimmed = () => page.evaluate(() => [...document.querySelectorAll('.fixed.inset-0.lx-dialog-motion')].map((el) => el.getBoundingClientRect().width));
			await expect.poll(dimmed, { message: `${message}: the page is dimmed from edge to edge` }).toEqual([874]);
		}
		// One fits. A plain notice that comes after must not cover Undo, whose time runs on.
		await page.evaluate((type) => window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message: 'PDF ready.', opts: { duration: Number.POSITIVE_INFINITY } } })), NOTIFY_ACTION_EVENT);
		await expect.poll(() => shownToasts(page), { message: 'Undo stays in front of a later notice' }).toEqual(['Version from 12:04 restored, with every slide in it.Undo']);
		// Slid, the page only says so here, and a real press would miss.
		if (slid) await page.locator('[data-sonner-toast] [data-button]').evaluate((el) => (el as HTMLElement).click());
		else await page.locator('[data-sonner-toast] [data-button]').click();
		await expect(field, 'the press leaves the field its focus, so the keyboard stays').toBeFocused();
		await expect.poll(() => shownToasts(page), { message: 'the notice behind it is next' }).toEqual(['PDF ready.']);
		await field.evaluate((el) => (el as HTMLElement).blur());
		await expect.poll(() => page.evaluate(() => document.querySelector('[data-sonner-toast]')?.getAttribute('data-y-position')), { message: 'typing over: back in its corner' }).toBe('bottom');
		await ctx.close();
	});
}

// The same for a drawer: the Studio's panels are drawers on a phone. (The dialog above is the slide picker.) Firefox runs it for
// how it draws anew: a `:has` rule for this matched there and did nothing.
for (const turn of [{ angle: 90, side: 'right' }, { angle: 270, side: 'left' }] as const) {
	test(`@crosswidth @webkit-phone @gecko phone held sideways: a panel ends beside the notice at the ${turn.side}`, async ({ browser }) => {
		const { ctx, page } = await phoneThatTurns(browser, turn.angle);
		await page.getByRole('button', { name: CHROME.deckSettingsAt.mobileButton, exact: true }).first().click();
		const scope = page.getByRole('button', { name: 'Slide scope' });
		if ((await scope.getAttribute('aria-pressed')) !== 'true') await scope.click();
		await page.setViewportSize({ width: 874, height: 292 });
		await openSection(page, 'Comments');
		const field = page.getByRole('textbox', { name: 'New comment for this slide' });
		await field.focus();
		await page.evaluate(() => {
			const vv = window.visualViewport as VisualViewport;
			Object.defineProperty(vv, 'height', { configurable: true, get: () => 60 });
			vv.dispatchEvent(new Event('resize'));
		});
		await page.evaluate((type) => window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message: 'Slide deleted.', opts: { label: 'Undo', onClick: () => {}, duration: Number.POSITIVE_INFINITY } } })), NOTIFY_ACTION_EVENT);
		await expect(page.locator('[data-sonner-toast]').first()).toHaveAttribute('data-x-position', turn.side);
		// Every control of the panel, not only the field: each would lose its taps to the notice.
		await expect.poll(() => page.evaluate(() => {
			const t = document.querySelector('[data-sonner-toast]')?.getBoundingClientRect();
			return [...document.querySelectorAll('.lx-sheet-bottom :is(button, input, textarea, [role="switch"], [role="combobox"])')].filter((el) => {
				const r = el.getBoundingClientRect();
				return t && r.width && r.right > t.left && r.left < t.right;
			}).map((el) => el.getAttribute('aria-label') ?? el.textContent);
		}), { message: 'controls in the column where the notice stands' }).toEqual([]);
		await ctx.close();
	});
}

// A notice that stays has a close button too, and both must be above the keys. The page's own: a plan that is gone says "out of date".
test('@crosswidth @webkit-phone phone held sideways: a notice that stays shows its button and its close button above the keys', async ({ browser }, testInfo) => {
	const ctx = await browser.newContext({ viewport: { width: 402, height: 714 }, storageState: RENDER_NOTICES, hasTouch: true, isMobile: true });
	const page = await ctx.newPage();
	await page.route(/\/plans\/.*\.json/, (route) => route.fulfill({ status: 404, body: 'gone' }));
	await page.goto('/playground/?view=read');
	await expect(page.locator('[data-sonner-toast] [data-close-button]')).toBeVisible({ timeout: 30_000 });
	await page.evaluate(() => {
		const field = document.body.appendChild(document.createElement('input'));
		field.style.cssText = 'position:fixed;top:0;left:0';
		field.focus();
	});
	await page.setViewportSize({ width: 874, height: 292 });
	await page.evaluate(() => {
		const vv = window.visualViewport as VisualViewport;
		Object.defineProperty(vv, 'height', { configurable: true, get: () => 16 });
		vv.dispatchEvent(new Event('resize'));
	});
	await expect(page.locator('[data-sonner-toast]')).toHaveAttribute('data-y-position', 'top');
	const [toast, button, close] = await Promise.all(['', ' [data-button]', ' [data-close-button]'].map((part) => page.locator(`[data-sonner-toast]${part}`).boundingBox()));
	await page.screenshot({ path: testInfo.outputPath('toast-sideways-stays.png') });
	for (const [name, box] of Object.entries({ toast, button, close })) {
		expect((box?.y ?? 99) + (box?.height ?? 99), `${name}: all of it above the keys`).toBeLessThanOrEqual(85);
		expect(box?.x, `${name}: beside Safari's bar`).toBeGreaterThanOrEqual(742);
	}
	expect(close?.height, 'the close button keeps its size').toBeGreaterThanOrEqual(24);
	await page.locator('[data-sonner-toast] [data-close-button]').click();
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await ctx.close();
});

// The Playground's toaster rises over its walk bar (WalkBar registers it): on a phone the bar is the bottom of the screen.
for (const size of [SIZES[0], SIZES[2]]) {
	test(`${size.phone ? '@crosswidth @webkit-phone @gecko ' : '@crosswidth @webkit-tablet @gecko '}Playground ${size.width}px: the toast never covers the walk bar`, async ({ browser }, testInfo) => {
		const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, storageState: RENDER_NOTICES, hasTouch: size.phone, isMobile: size.phone });
		const page = await ctx.newPage();
		await page.goto('/playground/', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#pg-walk button').first()).toBeVisible();
		await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/);
		const frames = await film(page, 'Draft restored');
		await page.screenshot({ path: testInfo.outputPath(`toast-playground-${size.width}.png`) });
		expectClear(frames, `Playground ${size.width}px`);
		await ctx.close();
	});
}

// A toast already up when a sheet opens must not drop onto the sheet's rows (the checker's repro, 2026-12-18: the Undo
// toast fell onto Share's "Webpage" row once the sheet hid the strip that lifted it). The toast keeps its place (owner,
// 2026-12-18, event 3da5ccef: bottom-center on a phone, bottom-right on desktop and tablet; never the top), and the sheet
// makes room under it (ui/panel.tsx TOAST_ROOM): a phone's sheet fills the screen, and on desktop the bottom-right toast
// stands over the right-hand sheet. Every button in the sheet, its header's Back included, stays clear.
//
// Failing arm (2026-12-19): with TOAST_ROOM's pad taken out, 390 has the toast over Share's last visible rows and 1440
// over its bottom row.
for (const size of [SIZES[0], SIZES[2]]) {
	test(`${size.phone ? '@crosswidth @webkit-phone @gecko ' : '@crosswidth @webkit-tablet @gecko '}${size.name} (${size.width}px): a toast up when Share opens stays ${size.phone ? 'bottom-center' : 'bottom-right'} and the sheet makes room under it`, async ({ browser }, testInfo) => {
		const page = await open(browser, size);
		if (size.phone) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
		// The toast must outlive opening Share; film() keeps it up until the test ends.
		await film(page, 'Slide deleted');
		await page.getByRole('button', { name: 'Share', exact: true }).first().click();
		await expect(page.locator('[data-slot="persistent-surface-box"][role="dialog"]').first()).toBeVisible();
		// The sheet slides in: its rows are read where they stand, once its entrance has finished (a signal, not a
		// duration: HARD RULE #32).
		const sheet = page.locator('[data-slot="persistent-surface-box"][data-state="open"]');
		await expect(sheet).toBeVisible();
		await expect.poll(() => sheet.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length), { message: 'the sheet has finished sliding in' }).toBe(0);
		const frames = await film(page, null);
		await page.screenshot({ path: testInfo.outputPath(`toast-${size.width}-share.png`) });
		expectClear(frames, `${size.width}px Share sheet`);
		const t = frames.at(-1)?.toasts[0] as Box;
		expect(t.bottom, 'still at the bottom').toBeGreaterThan(size.height * (2 / 3));
		// The room is the toast's, no more: the sheet's content ends one gap (16 px) above the toast. A reach read before
		// the toast dropped (the strip's lift leaving with Share's open) left 150 px of dead band.
		const contentBottom = frames.at(-1)?.sheet as number;
		expect(Math.abs(t.top - contentBottom - 16), "the sheet's content ends one gap above the toast").toBeLessThanOrEqual(2);
		await page.context().close();
	});
}

// The room never moves a sheet the reader is reading: Share open at its top, a toast arrives, and the first row stays
// where it was. Only a control the room would hide comes back into view (ui/toast-reach.ts `keepInView`). Failing arm
// (2026-12-19): the first cut scrolled every open sheet by the room's growth, and this row rose 86 px.
test('@crosswidth @webkit-phone @gecko phone (390px): a toast arriving over Share at its top moves none of its rows', async ({ browser }) => {
	const page = await open(browser, SIZES[2]);
	await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await page.getByRole('button', { name: 'Share', exact: true }).first().click();
	const sheet = page.locator('[data-slot="persistent-surface-box"][data-state="open"]');
	await expect(sheet).toBeVisible();
	await expect.poll(() => sheet.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length), { message: 'the sheet has finished sliding in' }).toBe(0);
	const row = sheet.getByRole('button').filter({ hasText: /Collaborate live/ }).first();
	const before = await row.boundingBox();
	const frames = await film(page, 'Link copied');
	const after = await row.boundingBox();
	expect(frames.at(-1)?.toasts.length, 'a toast came').toBeGreaterThan(0);
	expect(after?.y, 'the first row stays put').toBeCloseTo(before?.y ?? Number.NaN, 0);
	await page.context().close();
});

// Over Present, the bottom stays clear above the dock (the strip under it still lifts the toaster); the top would cover
// Present's exit and view buttons.
test('@crosswidth @webkit-phone @gecko phone (390px): a toast raised over Present covers none of its controls', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	await page.locator('button:visible', { hasText: /^Present$/ }).first().click();
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible();
	const frames = await film(page, 'Slide deleted');
	await page.screenshot({ path: testInfo.outputPath('toast-390-present.png') });
	expectClear(frames, '390px Present');
	await page.context().close();
});
