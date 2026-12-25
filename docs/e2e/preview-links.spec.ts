import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import { enterPresent, expect, gotoStudio, isPhone, LIVE_PREVIEW, railButtons, test, typeDeck } from './studio-fixture';

// ── A link on a live slide, in the Studio's editing preview and in Present ────────────────────────────────────────
//
// Both put the slide in a `pointer-events-none` box so the pane owns swipe, pinch and pan; the pane hit-tests a tap
// into the frame (docs/src/playground/link-press.ts, link-host.js). Chosen over per-link hit boxes and a real-link
// overlay by a measured bakeoff (engineering/decisions/2026-12-20-preview-link-taps.md): boxes broke a pinch that
// started on a link. Owner, 2026-12-20: "go with C3, yes to links in Present"; 2026-12-23, "Edit shows, present opens":
// in the preview a tap shows the address with Open (Ctrl/Cmd-click opens at once), in Present a tap opens
// (engineering/decisions/2026-12-23-link-gesture-model.md). A press-and-hold is #4352's (link-safety.spec.ts).
//
// REAL input only: `page.mouse`, `page.touchscreen`, and Chromium's browser-level touch (CDP) for a hold, a pinch and
// a swipe. Never an event dispatched on the frame's document: that skips the `pointer-events: none` box and
// hit-testing, the false positive the chart-detail record documents (2026-07-22-chart-detail-studio-preview.md).

const WEB = 'https://example.com/docs';
const DECK = ['---', 'marp: true', '---', '', '# The first slide', '', 'No links here.', '', '---', '', '# Links here', '', `- [the web page](${WEB})`, '- [to slide one](#1)', '- [an email](mailto:team@example.com)', '- plain words to start a swipe on', ''].join('\n');
const PRESENTED = '[aria-label="Presented slide"] iframe.live';

/** Answer the example host here, and record each request's Referer. */
async function stubWeb(context: BrowserContext): Promise<string[]> {
	const referers: string[] = [];
	await context.route(/^https:\/\/example\.com\//, (route) => {
		referers.push(route.request().headers().referer ?? '');
		return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>web page</title>' });
	});
	return referers;
}

/** The screen point at the middle of the link with this address, through the frame's scale and zoom. */
function centerOf(page: Page, frameSel: string, href: string) {
	return page.evaluate(
		([sel, h]) => {
			const fr = document.querySelector(sel) as HTMLIFrameElement;
			const r = (fr.contentDocument?.querySelector(`a[href="${h}"]`) as HTMLElement).getClientRects()[0];
			const box = fr.getBoundingClientRect();
			const S = box.width / fr.offsetWidth;
			return { x: box.left + (r.left + r.width / 2) * S, y: box.top + (r.top + r.height / 2) * S };
		},
		[frameSel, href] as const,
	);
}

/**
 * Wait until the frame shows its slide for real: revealed (a loader host holds it at `opacity: 0` and a placeholder
 * scale until the slide paints) and not mid-load. The same two signals link-host.js `frameSettled` reads. Measuring a
 * link before then reads the placeholder scale, and the tap lands where the link is not (#32: wait for the signal).
 */
async function slideShown(page: Page, frameSel: string) {
	await expect
		.poll(() =>
			page.evaluate((sel) => {
				const fr = document.querySelector(sel) as HTMLIFrameElement | null;
				const host = fr?.parentElement as (HTMLElement & { __latticePendingLoad?: boolean }) | null | undefined;
				return Boolean(fr && fr.style.opacity !== '0' && host?.__latticePendingLoad !== true && fr.getBoundingClientRect().width > 0);
			}, frameSel),
		)
		.toBe(true);
}

/** Each modifier click at `p` opens the page at once, safely: no opener, no referrer. */
async function expectModifierClicksOpen(page: Page, context: BrowserContext, referers: string[], p: { x: number; y: number }, mods: Array<'Control' | 'Meta' | 'Shift' | 'Alt'>) {
	for (const mod of mods) {
		const got = await opens(context, referers, async () => {
			await page.keyboard.down(mod);
			await page.mouse.click(p.x, p.y);
			await page.keyboard.up(mod);
		});
		expect(got, `a ${mod} click`).toEqual({ url: WEB, openerNull: true, referer: '' });
	}
}

/** Run `act` and return the page it opened (url, opener, referer), or null when none opened. */
async function opens(context: BrowserContext, referers: string[], act: () => Promise<void>, wait = 10_000) {
	const before = referers.length;
	const opened = context.waitForEvent('page', { timeout: wait }).catch(() => null);
	await act();
	const tab = await opened;
	if (!tab) return null;
	await tab.waitForLoadState('domcontentloaded');
	await expect.poll(() => referers.length, { timeout: 10_000 }).toBeGreaterThan(before);
	const got = { url: tab.url(), openerNull: await tab.evaluate(() => window.opener === null), referer: referers[referers.length - 1] };
	await tab.close();
	return got;
}

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) =>
	cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id, radiusX: 1, radiusY: 1, force: 1 })) });

/** In the preview, a tap shows the address with Open: wait for it, check nothing opened yet, then press Open. */
async function openFromBubble(page: Page, context: BrowserContext, referers: string[], tap: () => Promise<void>) {
	const early = await opens(context, referers, tap, 1_500);
	expect(early, 'a tap in the preview opened the link before Open').toBeNull();
	await expect(page.locator('[data-lat-link-tip]')).toContainText(WEB);
	return opens(context, referers, () => page.locator('[data-link-open]').click());
}

async function studioOnLinks(page: Page) {
	await gotoStudio(page);
	// typeDeck opens the phone's source view and returns to its preview; the caret ends on the links slide.
	await typeDeck(page, DECK);
	if (!isPhone(page)) {
		await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(2);
		await railButtons(page).nth(1).click();
	}
	await expect(page.frameLocator(LIVE_PREVIEW).locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
	await slideShown(page, LIVE_PREVIEW);
}

test.describe('links on a live slide', () => {
	let referers: string[];
	test.beforeEach(async ({ context }) => {
		referers = await stubWeb(context);
	});

	test('the Studio preview: a tap shows the address with Open, Open opens safely, and a slide link moves the deck @crosswidth @webkit-tablet @webkit-phone @gecko', async ({ page, context }, info) => {
		await studioOnLinks(page);
		const tap = async (at: { x: number; y: number }) => (info.project.use.hasTouch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
		const at = page.url();
		const got = await openFromBubble(page, context, referers, async () => tap(await centerOf(page, LIVE_PREVIEW, WEB)));
		expect(got, 'Open opened no tab').toEqual({ url: WEB, openerNull: true, referer: '' });
		expect(page.url()).toBe(at);
		await expect(page.locator('[data-lat-link-tip]')).toHaveCount(0);
		await tap(await centerOf(page, LIVE_PREVIEW, '#1'));
		await expect(page.frameLocator(LIVE_PREVIEW).locator('h1')).toHaveText('The first slide', { timeout: 15_000 });
	});

	test('the Studio preview, by mouse: hover shows the address; a Ctrl or Cmd click opens at once @crosswidth', async ({ page, context }, info) => {
		test.skip(Boolean(info.project.use.hasTouch), 'a touchscreen has no hover');
		await studioOnLinks(page);
		const p = await centerOf(page, LIVE_PREVIEW, WEB);
		await page.mouse.move(p.x - 4, p.y);
		await page.mouse.move(p.x, p.y);
		await expect(page.locator('[data-lat-link-tip]')).toHaveText(WEB);
		await expect(page.locator('[data-link-open]')).toHaveCount(0);
		await expectModifierClicksOpen(page, context, referers, p, ['Control', 'Meta', 'Shift', 'Alt']);
		// A middle drag that starts on the link still zooms, and opens nothing.
		const zoomed = await opens(context, referers, async () => {
			await page.mouse.move(p.x, p.y);
			await page.mouse.down({ button: 'middle' });
			await page.mouse.move(p.x, p.y - 120, { steps: 6 });
			await page.mouse.up({ button: 'middle' });
		}, 2_000);
		expect(zoomed, 'a middle drag on the link opened a page').toBeNull();
		await expect(page.getByRole('button', { name: /Reset zoom to fit/ })).toBeVisible();
	});

	test('the Studio preview, by touch: a pinch or swipe that starts on a link still pinches or swipes @parity', async ({ page, context, browserName }) => {
		test.skip(browserName !== 'chromium', 'browser-level multi-touch is Chromium only');
		await studioOnLinks(page);
		const cdp = await context.newCDPSession(page);
		const link = await centerOf(page, LIVE_PREVIEW, WEB);
		// A pinch with one finger on the link zooms, and turns no slide.
		const other = { x: link.x + 120, y: link.y + 40 };
		await touch(cdp, 'touchStart', [link]);
		await touch(cdp, 'touchStart', [link, other]);
		for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', [{ x: link.x - i * 8, y: link.y }, { x: other.x + i * 8, y: other.y }]);
		await touch(cdp, 'touchEnd', []);
		await expect(page.getByRole('button', { name: /Reset zoom to fit/ })).toBeVisible();
		await expect(page.frameLocator(LIVE_PREVIEW).locator('h1')).toHaveText('Links here');
		await page.getByRole('button', { name: /Reset zoom to fit/ }).click();
		// A swipe that starts on the link turns the slide, and opens nothing.
		const from = await centerOf(page, LIVE_PREVIEW, WEB);
		const swiped = await opens(
			context,
			referers,
			async () => {
				await touch(cdp, 'touchStart', [from]);
				for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', [{ x: from.x + i * 25, y: from.y }]);
				await touch(cdp, 'touchEnd', []);
				await expect(page.frameLocator(LIVE_PREVIEW).locator('h1')).toHaveText('The first slide', { timeout: 15_000 });
			},
			2_000,
		);
		expect(swiped, 'a swipe from a link opened it').toBeNull();
	});

	// A PANEL OVER THE SLIDE (the chat draft's band and draft slide, a file preview) sits inside the same pane, exactly over
	// the live slide. A click on it is the panel's: it must never also open the link hidden under it. Stood in by a
	// full-pane panel in the PARENT page, as PreviewOverlays draws one (\`absolute inset-0 z-20\`); the click is real.
	test('the Studio preview: a click on a panel over the slide never opens the link under it @crosswidth', async ({ page, context }, info) => {
		test.skip(Boolean(info.project.use.hasTouch), 'the mouse path is the one a panel button takes on every device');
		await studioOnLinks(page);
		const p = await centerOf(page, LIVE_PREVIEW, WEB);
		await page.evaluate(() => {
			const holder = (document.querySelector('[aria-label="Live deck preview"]') as HTMLElement).closest('[data-slide-frame]')?.parentElement as HTMLElement;
			const panel = document.createElement('div');
			panel.className = 'absolute inset-0 z-20';
			panel.innerHTML = '<button type="button" id="panel-apply" style="width:100%;height:100%">Apply</button>';
			(window as unknown as { __applied: number }).__applied = 0;
			panel.querySelector('button')?.addEventListener('click', () => {
				(window as unknown as { __applied: number }).__applied++;
			});
			holder.append(panel);
		});
		expect(await opens(context, referers, () => page.mouse.click(p.x, p.y), 2_000), 'a click on the panel opened the link under it').toBeNull();
		expect(await page.evaluate(() => (window as unknown as { __applied: number }).__applied)).toBe(1);
		await page.mouse.move(p.x + 2, p.y);
		await expect(page.locator('[data-lat-link-tip]')).toHaveCount(0);
	});

	// An email link goes to the mail app: a page-level hand-off (the page's CSP refuses a hidden frame's mailto:, and the
	// Windows desktop app sees only the page's own navigations). A live session's unload listeners (its prompt, its peer
	// library leaving the room) never hear it: link-open.mjs `guardHandOff` stops the event first. The hand-off is PROVEN, not just harmless: the
	// anchor the page clicked is recorded, and no Content-Security-Policy refusal is logged.
	test('the Studio preview: an email link hands off and the page stays @crosswidth @webkit-tablet @gecko', async ({ page, browserName }, info) => {
		await page.addInitScript(() => {
			// The page only, as the live session's guard is: an init script also runs in every slide frame.
			if (window !== window.top) return;
			const w = window as unknown as { __handedOff: string[] };
			w.__handedOff = [];
			const click = HTMLAnchorElement.prototype.click;
			HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
				// Recorded, then let through: the real navigation is what fires the unload guard below.
				if (/^(?:mailto|tel):/i.test(this.href)) w.__handedOff.push(this.href);
				return click.call(this);
			};
		});
		await studioOnLinks(page);
		// The hand-off guard is up from load, before any live session could join (link-open.mjs `guardHandOff`).
		expect(await page.evaluate(() => (window as unknown as { __linkHandOffGuard?: boolean }).__linkHandOffGuard)).toBe(true);
		// What a live session puts on the page once it joins: its "leave this page?" guard, and its peer library's listener
		// that LEAVES THE ROOM on `beforeunload` (trystero room.mjs). Neither may run for a hand-off.
		await page.evaluate(() => {
			const live = window as unknown as { __leftRoom: number; __handOffMarks: number };
			live.__leftRoom = 0;
			// The page's hand-off mark lasts a second (link-open.mjs `handOffLink`); count each time it is SET, so the
			// check below reads work done, not a mark a slow machine may already have cleared. Set here, in the page's
			// own world: WebKit runs init scripts in another.
			live.__handOffMarks = 0;
			let mark = false;
			Object.defineProperty(window, '__linkHandingOff', {
				configurable: true,
				get: () => mark,
				set: (v: boolean) => {
					if (v) live.__handOffMarks++;
					mark = v;
				},
			});
			window.addEventListener('beforeunload', (e) => e.preventDefault());
			window.addEventListener('beforeunload', () => {
				live.__leftRoom++;
			});
		});
		const dialogs: string[] = [];
		const refused: string[] = [];
		page.on('dialog', (d) => {
			dialogs.push(d.type());
			void d.dismiss();
		});
		page.on('console', (m) => {
			if (/content security policy|user gesture|not allowed to launch/i.test(m.text())) refused.push(m.text());
		});
		const at = page.url();
		const p = await centerOf(page, LIVE_PREVIEW, 'mailto:team@example.com');
		// In the preview the tap shows the address with Open; Open hands it to the mail app.
		await (info.project.use.hasTouch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
		await expect(page.locator('[data-lat-link-tip]')).toContainText('team@example.com');
		await page.locator('[data-link-open]').click();
		// The hand-off ran: the page was marked for its second (link-open.mjs `handOffLink`) on every engine; Chromium and
		// Gecko also show the anchor click itself (WebKit's patched prototype is not the one its `click()` calls).
		await expect.poll(() => page.evaluate(() => (window as unknown as { __handOffMarks: number }).__handOffMarks)).toBe(1);
		if (browserName !== 'webkit') await expect.poll(() => page.evaluate(() => (window as unknown as { __handedOff: string[] }).__handedOff)).toEqual(['mailto:team@example.com']);
		await expect(page.frameLocator(LIVE_PREVIEW).locator('h1')).toHaveText('Links here');
		expect(page.url()).toBe(at);
		expect(dialogs).toEqual([]);
		expect(await page.evaluate(() => (window as unknown as { __leftRoom: number }).__leftRoom), 'a hand-off reached the room\'s unload listener').toBe(0);
		expect(refused, 'the browser refused the hand-off').toEqual([]);
	});

	test('Present: a click or tap opens a link safely; a middle click stays the zoom and opens nothing @crosswidth @webkit-tablet', async ({ page, context }, info) => {
		await studioOnLinks(page);
		await enterPresent(page);
		await expect(page.frameLocator(PRESENTED).locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
		await slideShown(page, PRESENTED);
		const p = await centerOf(page, PRESENTED, WEB);
		const tap = async () => (info.project.use.hasTouch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
		expect(await opens(context, referers, tap), 'a tap on the link opened no tab').toEqual({ url: WEB, openerNull: true, referer: '' });
		if (info.project.use.hasTouch) return;
		await expectModifierClicksOpen(page, context, referers, p, ['Control', 'Meta', 'Shift', 'Alt']);
		expect(await opens(context, referers, () => page.mouse.click(p.x, p.y, { button: 'middle' }), 2_000), 'a middle click opened a page').toBeNull();
		await expect(page.frameLocator(PRESENTED).locator('h1')).toHaveText('Links here');
		// A slide link moves Present to that slide, through the view's slide map.
		const one = await centerOf(page, PRESENTED, '#1');
		await page.mouse.click(one.x, one.y);
		await expect(page.frameLocator(PRESENTED).locator('h1')).toHaveText('The first slide', { timeout: 15_000 });
	});

	test('Present with a Stage: a click on a link in the Next slide tile shows nothing and opens nothing @crosswidth', async ({ page, context }) => {
		await studioOnLinks(page);
		// Present from the first slide, so the Next tile shows the links slide.
		test.skip(isPhone(page), 'a phone has no Stage');
		await railButtons(page).nth(0).click();
		await enterPresent(page);
		const dialog = page.getByRole('dialog', { name: 'Present' });
		const launcher = dialog.getByRole('button', { name: 'Stage', exact: true });
		test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');
		const popup = context.waitForEvent('page');
		await launcher.click();
		await popup;
		const TILE = '[aria-label="Notes and next slide"] [data-slide-frame] iframe.live';
		await expect(page.frameLocator(TILE).locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
		await slideShown(page, TILE);
		const p = await centerOf(page, TILE, WEB);
		expect(await opens(context, referers, () => page.mouse.click(p.x, p.y), 2_000), 'a click on the tile opened a page').toBeNull();
		await expect(page.locator('[data-lat-link-tip]')).toHaveCount(0);
		await expect(page.frameLocator(PRESENTED).locator('h1')).toHaveText('The first slide');
	});

	test('Present, sideways on a phone, by touch: a tap on a heading link under the faded top bar opens the link, not a control, and leaves the controls away @parity', async ({ page, context, browserName }, info) => {
		test.skip(browserName !== 'chromium' || !info.project.use.hasTouch || !isPhone(page), "a real touch (CDP) on a phone; WebKit's tap skips the pane (engineering/gotchas/browser-engine.md)");
		await gotoStudio(page);
		await typeDeck(page, ['---', 'marp: true', '---', '', `## [A web page](${WEB})`, ''].join('\n'));
		await expect(page.frameLocator(LIVE_PREVIEW).locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
		await enterPresent(page);
		// The iPhone Simulator's sideways Safari viewport, where the slide's heading sits under the top bar.
		await page.setViewportSize({ width: 874, height: 338 });
		const dialog = page.getByRole('dialog', { name: 'Present' });
		await expect(dialog.locator('[data-present-immersive]')).toBeVisible();
		await expect(dialog).not.toHaveAttribute('data-settling', /.*/);
		await expect(page.frameLocator(PRESENTED).locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
		await slideShown(page, PRESENTED);
		const top = dialog.locator('[data-present-chrome="top"]');
		await expect(top).toHaveCSS('opacity', '0', { timeout: 8_000 });
		const p = await centerOf(page, PRESENTED, WEB);
		const slides = dialog.getByRole('button', { name: 'Slides' });
		const sb = await slides.boundingBox();
		expect(sb && Math.abs(p.y - (sb.y + sb.height / 2)) < sb.height, `the link (y ${Math.round(p.y)}) is level with the Slides button (${JSON.stringify(sb)})`).toBe(true);
		const cdp = await context.newCDPSession(page);
		let barMidTouch = '';
		const got = await opens(context, referers, async () => {
			await touch(cdp, 'touchStart', [p]);
			// While the finger is down the faded bar must still take no input: iOS hit-tests the tap's click about 20 ms after
			// the lift, and a bar woken at the touch's start took it (harness run 51732416865: Slides). Two frames let a wake
			// render, had there been one. (Chromium sends a touch's click to where the finger landed, so the outcome below
			// alone cannot fail here.)
			await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
			barMidTouch = await top.evaluate((el) => getComputedStyle(el).pointerEvents);
			await touch(cdp, 'touchEnd', []);
		});
		expect(barMidTouch, 'the faded top bar took input while a touch that landed under it was down').toBe('none');
		expect(got, 'the tap pressed a control, not the link under it').toEqual({ url: WEB, openerNull: true, referer: '' });
		await expect(slides).toHaveAttribute('aria-pressed', 'false');
		// The tap was the link's: the controls stay away (claim 11).
		expect(await dialog.locator('[data-present-chrome="dock"]').evaluate((d) => d.classList.contains('pointer-events-auto')), 'the link tap brought the controls back').toBe(false);
	});

	test('Present, sideways on a phone: a tap on a link opens it and leaves the faded controls away; a tap on plain words brings them back @webkit-phone', async ({ page, context }, info) => {
		test.skip(!info.project.use.hasTouch || !isPhone(page), 'the sideways-phone Present is a phone layout');
		await studioOnLinks(page);
		await enterPresent(page);
		await page.setViewportSize({ width: 852, height: 393 });
		const dialog = page.getByRole('dialog', { name: 'Present' });
		await expect(dialog.locator('[data-present-immersive]')).toBeVisible();
		await expect(dialog).not.toHaveAttribute('data-settling', /.*/);
		await expect(page.frameLocator(PRESENTED).locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
		await slideShown(page, PRESENTED);
		const top = dialog.locator('[data-present-chrome="top"]');
		await expect(top).toHaveCSS('opacity', '0', { timeout: 8_000 });
		const p = await centerOf(page, PRESENTED, WEB);
		expect(await opens(context, referers, () => page.touchscreen.tap(p.x, p.y)), 'a tap on the link opened no tab').toEqual({ url: WEB, openerNull: true, referer: '' });
		// The tap was the link's: the controls stay away. Read after the next frame, once any toggle would have landed.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		expect(await dialog.locator('[data-present-chrome="dock"]').evaluate((d) => d.classList.contains('pointer-events-auto')), 'a link tap brought the controls back').toBe(false);
		// The same tap on plain words is the controls' own, so the check above can fail.
		const words = await page.evaluate((sel) => {
			const fr = document.querySelector(sel) as HTMLIFrameElement;
			const li = [...(fr.contentDocument?.querySelectorAll('li') ?? [])].find((l) => /plain words/.test(l.textContent ?? '')) as HTMLElement;
			const r = li.getClientRects()[0];
			const box = fr.getBoundingClientRect();
			const S = box.width / fr.offsetWidth;
			return { x: box.left + (r.left + 12) * S, y: box.top + (r.top + r.height / 2) * S };
		}, PRESENTED);
		await page.touchscreen.tap(words.x, words.y);
		await expect(top).toHaveCSS('opacity', '1');
	});
});
