// @critical: security and privacy
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BrowserContext, Frame, Page } from '@playwright/test';
import { enterPresent, expect, gotoStudio, isPhone, railButtons, setEditorContent, test } from './studio-fixture';

// ── Deck links, on every surface that shows a live slide (owner decision 2026-12-18, event fc7c8b97) ──────────────
//
// A deck link goes to another slide, a web page, an email or a phone number, and nowhere else (content-policy.js
// `linkHrefKind`). A web link opens in a NEW TAB with no opener and no referrer, for a plain, middle, Ctrl, Cmd,
// Shift or Alt click alike (lib/core/link-open.mjs), and shows its real address on hover (`title`). Driven here on the
// surfaces a reader clicks: the Playground preview, the Studio's Present dialog, the Stage (the audience window,
// where a click is never a link) and the exported player, in Chromium and WebKit (HARD RULE #23).
//
// The web pages are this spec's own: every request to the example hosts is answered here, so the spec reads the
// request's `Referer` header and the new page's `window.opener` without leaving the machine.

const WEB = 'https://example.com/feybon';
const DECK = [
	'---',
	'marp: true',
	'---',
	'',
	'# Links start here',
	'',
	'---',
	'',
	'## Every kind of link',
	'',
	`- [the web page](${WEB})`,
	'- [an email](mailto:team@example.com)',
	'- [a phone](tel:+15550100)',
	'- [back to the start](#1)',
	'- [an http page](http://example.com/plain)',
	'- <a href="ftp://example.com/files">an ftp folder</a>',
	'',
].join('\n');

/** The press-and-hold deck: the links on its only slide. */
const HOLD_DECK = ['---', 'marp: true', '---', '', '## Every kind of link', '', `- [the web page](${WEB})`, '- [a phone](tel:+15550100)', ''].join('\n');

/** The six ways a reader clicks a link: the click the browser leaves to the page, and every modifier. */
const CLICKS: { name: string; opts: Parameters<Page['click']>[1] }[] = [
	{ name: 'plain', opts: {} },
	{ name: 'middle', opts: { button: 'middle' } },
	{ name: 'Control', opts: { modifiers: ['Control'] } },
	{ name: 'Meta', opts: { modifiers: ['Meta'] } },
	{ name: 'Shift', opts: { modifiers: ['Shift'] } },
	{ name: 'Alt', opts: { modifiers: ['Alt'] } },
];

/** Answer the example hosts here, and record each request's Referer. */
async function stubWeb(context: BrowserContext): Promise<string[]> {
	const referers: string[] = [];
	await context.route(/^https?:\/\/(?:[^/]*\.)?example\.(?:com|net)\//, (route) => {
		referers.push(route.request().headers().referer ?? '');
		return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>web page</title><p>web page</p>' });
	});
	return referers;
}

/**
 * Click the web link in `frame` one way, and return what opened: the new page's URL and its `window.opener`, and
 * the Referer its request carried. Null when no page opened within the wait.
 */
async function clickWeb(context: BrowserContext, frame: Frame, referers: string[], click: (typeof CLICKS)[number]) {
	return opensTab(context, referers, () => frame.locator(`a[href="${WEB}"]`).click(click.opts));
}

/** Run `act` and return the tab it opened (url, opener, referer), or null when none opened within the wait. */
async function opensTab(context: BrowserContext, referers: string[], act: () => Promise<void>) {
	const before = referers.length;
	const opened = context.waitForEvent('page', { timeout: 10_000 }).catch(() => null);
	await act();
	const page = await opened;
	if (!page) return null;
	await page.waitForLoadState('domcontentloaded');
	await expect.poll(() => referers.length, { timeout: 10_000 }).toBeGreaterThan(before);
	const opener = await page.evaluate(() => window.opener === null);
	const url = page.url();
	await page.close();
	return { url, openerNull: opener, referer: referers[referers.length - 1] };
}

/** The links a slide frame shows, and what each carries. */
async function linksOf(frame: Frame) {
	return frame.locator('a').evaluateAll((as) => as.map((a) => ({ text: a.textContent?.trim(), href: a.getAttribute('href'), title: a.getAttribute('title'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })));
}

/** What every surface owes: only the four kinds are links, each web link safe however it is opened. */
async function expectSafeLinks(frame: Frame) {
	const links = await linksOf(frame);
	const by = Object.fromEntries(links.map((l) => [l.text, l]));
	expect(by['the web page']).toEqual({ text: 'the web page', href: WEB, title: WEB, target: '_blank', rel: 'noopener noreferrer' });
	expect(by['an email']).toMatchObject({ href: 'mailto:team@example.com', title: 'team@example.com' });
	expect(by['a phone']).toMatchObject({ href: 'tel:+15550100', title: '+15550100' });
	expect(by['back to the start']).toMatchObject({ href: '#1' });
	// The refused addresses are plain text: no link element carries them, and the words are still there.
	expect(links.some((l) => /^(?:http|ftp):/i.test(l.href ?? ''))).toBe(false);
	await expect(frame.locator('body')).toContainText('an http page');
	await expect(frame.locator('body')).toContainText('an ftp folder');
}

/**
 * A plain tap in a preview someone is writing shows the address with Open (owner, 2026-12-23, "Edit shows, present
 * opens"): the bubble is the page's (link-tip.js), nothing opens until Open, and Open opens the page safely.
 */
async function openViaBubble(page: Page, context: BrowserContext, frame: Frame, referers: string[]) {
	const shown = context.waitForEvent('page', { timeout: 1_500 }).catch(() => null);
	await frame.locator(`a[href="${WEB}"]`).click();
	const open = page.locator('[data-link-open]');
	await expect(open).toBeVisible();
	await expect(page.locator('[data-fey-link-tip]')).toContainText(WEB);
	expect(await shown, 'a plain tap opened the link before Open').toBeNull();
	return opensTab(context, referers, () => open.click());
}

/** Every click opens the page in a new tab with no opener and no referrer, and the deck stays where it was. */
async function expectSafeOpens(page: Page, context: BrowserContext, frame: Frame, referers: string[], { plainShows = false } = {}) {
	const at = page.url();
	for (const click of CLICKS) {
		const got = plainShows && click.name === 'plain' ? await openViaBubble(page, context, frame, referers) : await clickWeb(context, frame, referers, click);
		expect(got, `${click.name} click opened no tab`).not.toBeNull();
		expect(got, `${click.name} click`).toEqual({ url: WEB, openerNull: true, referer: '' });
		expect(page.url(), `${click.name} click moved the deck`).toBe(at);
	}
	// A plain click on refused text opens nothing.
	const opened = context.waitForEvent('page', { timeout: 2_000 }).catch(() => null);
	await frame.getByText('an http page').click();
	expect(await opened, 'plain text opened a page').toBeNull();
	// A slide link stays in the frame: a srcdoc frame would otherwise read `#1` against the page's address and load
	// the page into itself.
	const frameUrl = frame.url();
	await frame.locator('a[href="#1"]').click();
	await expect(frame.locator('section[data-feybon-slide]').first()).toBeAttached();
	expect(frame.url(), 'a slide link navigated the frame').toBe(frameUrl);
	expect(page.url()).toBe(at);
}

/** Open the Studio on the deck and present its links slide; the Present dialog. */
async function presentLinksSlide(page: Page) {
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(2);
	await railButtons(page).nth(1).click();
	return enterPresent(page);
}

/**
 * No click of any kind on `link` opens a page, and `page` stays where it is. ONE watch covers every click: armed
 * before the first, held 2 s past the last, and it names the click in progress when a page opened. A 2 s wait after each click
 * spent 12 s of the 60 s budget on waiting alone, and the Stage test ran 57 to 60 s at 6 workers on webkit-tablet
 * (2 runs in 10 timed out, 2026-12-24): the fixed waits and the slow steps shared one total (HARD RULE #32).
 */
async function expectNothingOpens(context: BrowserContext, page: Page, link: ReturnType<Page['locator']>) {
	const at = page.url();
	const opened: string[] = [];
	let on = '';
	const onPage = () => opened.push(on);
	context.on('page', onPage);
	try {
		for (const click of CLICKS) {
			on = `the ${click.name} click`;
			await link.click({ ...click.opts, force: true });
			expect(page.url()).toBe(at);
		}
		on = 'the 2 s after the last click';
		await context.waitForEvent('page', { timeout: 2_000 }).catch(() => null);
	} finally {
		context.off('page', onPage);
	}
	expect(opened, 'a page opened').toEqual([]);
	// Again after the hold: a click that moves the page itself a moment later is caught here, as each old wait did.
	expect(page.url(), 'the page moved').toBe(at);
}

test.describe('deck links', () => {
	let referers: string[];
	// The Stage test opens no web page, so it routes nothing: with a context route active, the Stage window (an
	// `about:blank` popup the console writes into) never set `data-stage-ready` in Chromium (measured 2026-12-18, three
	// runs of three), and without one it does. Only the tests that open a web page route the example hosts.
	test.beforeEach(async ({ context }, info) => {
		if (!info.title.includes('the Stage')) referers = await stubWeb(context);
	});

	test('the Playground preview: safe links; a tap shows the address with Open, a modifier click opens @crosswidth @webkit-tablet', async ({ page, context }) => {
		test.skip(isPhone(page), 'a phone has no mouse to middle- or modifier-click with');
		await page.addInitScript((s) => {
			try {
				localStorage.setItem('feybon-docs-pg-source', s);
			} catch {}
		}, DECK);
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		const host = page.locator('#preview');
		await expect(page.frameLocator('#preview').locator('a[href="tel:+15550100"]')).toHaveCount(1, { timeout: 40_000 });
		const frame = (await (await host.elementHandle())?.contentFrame()) as Frame;
		await expectSafeLinks(frame);
		await expectSafeOpens(page, context, frame, referers, { plainShows: true });
	});

	// A press-and-hold on a phone: Safari's link menu does not reach a link in the srcdoc preview (the owner's iPhone
	// selected the text instead, 2026-12-21), so the frame's guard (frame-agents.mjs `linkGuardAgent`) shows the
	// address in the page's bubble (link-tip.js). A finger held still shows the address and its lift opens nothing; a quick tap still opens.
	test('the Playground preview: a press-and-hold shows the address and opens nothing @crosswidth @webkit-tablet @webkit-phone @parity', async ({ page, context }) => {
		await page.addInitScript((s) => {
			try {
				localStorage.setItem('feybon-docs-pg-source', s);
			} catch {}
		}, DECK);
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		// Below the two-pane width (a phone, a portrait tablet) Edit hides the preview: a reader opens Explore (the eye) to
		// see the deck, and so does this test.
		await page.locator('.cm-content').waitFor();
		if (!(await page.locator('#preview').isVisible())) await page.getByRole('tab', { name: 'Explore' }).click();
		await expect(page.frameLocator('#preview').locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 40_000 });
		const frame = (await (await page.locator('#preview').elementHandle())?.contentFrame()) as Frame;
		const link = frame.locator(`a[href="${WEB}"]`);
		await link.scrollIntoViewIfNeeded();
		const box = await link.evaluate((a) => {
			const r = a.getBoundingClientRect();
			return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
		});
		const finger = (type: string) => link.dispatchEvent(type, { pointerType: 'touch', isPrimary: true, bubbles: true, clientX: box.x, clientY: box.y });
		// On a touch screen the links take no text selection (the hold is the frame's); with a mouse they keep it, so
		// copying a paragraph that spans a link still copies the link's words.
		const sel = await link.evaluate((a) => ({ coarse: matchMedia('(pointer: coarse)').matches, value: getComputedStyle(a).webkitUserSelect || getComputedStyle(a).userSelect }));
		if (sel.coarse) expect(sel.value).toBe('none');
		else expect(sel.value).not.toBe('none');
		// Held still: the bubble names the address, and nothing opens on the lift (nor on the click a lift can bring).
		const opened = context.waitForEvent('page', { timeout: 2_000 }).catch(() => null);
		await finger('pointerdown');
		// The page draws it (link-tip.js), the one bubble the Studio shows, at the page's size; the frame draws none.
		const tip = page.locator('[data-fey-link-tip]');
		await expect(tip).toHaveText(WEB, { timeout: 3_000 });
		await expect(tip).toHaveClass(/bg-popover/);
		await expect(frame.locator('[data-fey-link-tip]')).toHaveCount(0);
		await finger('pointerup');
		await link.dispatchEvent('click');
		expect(await opened, 'a press-and-hold opened a page').toBeNull();
		// (A finger that moves, or a mouse, shows no bubble: test/unit/core/link-open.test.js, on a fake clock.)
		// iOS often ends a long press with a cancel and no click: the next tap on the same link must still open.
		await finger('pointerdown');
		await expect(tip).toHaveText(WEB, { timeout: 3_000 });
		await finger('pointercancel');
		// A quick tap shows the address with Open (owner, 2026-12-23, "Edit shows, present opens"), and Open opens safely.
		const got = await openViaBubble(page, context, frame, referers);
		expect(got).toEqual({ url: WEB, openerNull: true, referer: '' });
	});

	// Present DRAWS the same safe links. Its card is pointer-events-none (a tap or a swipe is the gesture layer's), and the
	// gesture layer opens a tapped link by the same rule (owner, 2026-12-20, "yes to links in Present"): how a tap or a
	// click opens one there is docs/e2e/preview-links.spec.ts.
	test('the Present dialog: the same safe links @crosswidth @webkit-tablet', async ({ page }) => {
		test.skip(isPhone(page), 'presentLinksSlide types into the desktop editor; the phone path is preview-links.spec.ts');
		await presentLinksSlide(page);
		const host = page.locator('[aria-label="Presented slide"] iframe.live');
		await expect(page.frameLocator('[aria-label="Presented slide"] iframe.live').locator('a[href="tel:+15550100"]')).toHaveCount(1, { timeout: 30_000 });
		const frame = (await (await host.elementHandle())?.contentFrame()) as Frame;
		await expectSafeLinks(frame);
	});

	// The Studio's preview and Present: their slide box is pointer-events-none (the holder owns swipe, pinch and zoom),
	// so a press-and-hold is caught by the holder and hit-tested into the frame (docs/src/playground/link-hold-host.js),
	// and the bubble is drawn in the page. The owner's iPhone selected the whole slide there (2026-12-23, event
	// 1daff00b); the slide box now takes no selection and no callout. A browser harness with synthetic touch pointer
	// events; the iOS Simulator probe (PROBE=link-tap, LT_STUDIO) is the device-side surface.
	for (const where of ['the Studio preview', 'Present'] as const) {
		test(`${where}: a press-and-hold on a link shows its address and opens nothing @crosswidth @webkit-tablet @webkit-phone @parity`, async ({ page, context }) => {
			const frameSel = where === 'Present' ? '[aria-label="Presented slide"] iframe.live' : '[data-slide-frame] iframe.live';
			// One slide, the links on it, so no width needs the slide navigator (a phone has none).
			await gotoStudio(page);
			// A phone may open on its Preview tab, with the editor under Source.
			const sourceTab = page.getByRole('button', { name: 'Markdown source', exact: true });
			if (!(await page.getByLabel('Deck source').isVisible()) && (await sourceTab.count())) await sourceTab.first().click();
			await setEditorContent(page, HOLD_DECK);
			// A phone keeps the preview under its own tab.
			const previewTab = page.getByRole('button', { name: 'Preview', exact: true });
			if (!(await page.locator('[data-slide-frame] iframe.live').first().isVisible()) && (await previewTab.count())) await previewTab.first().click();
			if (where === 'Present') await enterPresent(page);
			const frameEl = page.locator(frameSel).first();
			await expect(page.frameLocator(frameSel).first().locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
			// The slide box takes no text selection and no system callout: the whole-slide selection the owner saw.
			const box = await page.locator(where === 'Present' ? '[aria-label="Presented slide"]' : '[data-slide-frame]').first().evaluate((el) => {
				const frame = el.closest('[data-slide-frame]') ?? el;
				const cs = getComputedStyle(frame);
				return cs.webkitUserSelect || cs.userSelect;
			});
			expect(box).toBe('none');
			// The link's center, in the page's coordinates, through the frame's scale.
			const at = await frameEl.evaluate((f: HTMLIFrameElement, href: string) => {
				const fr = f.getBoundingClientRect();
				const S = fr.width / f.offsetWidth;
				const r = f.contentDocument?.querySelector(`a[href="${href}"]`)?.getBoundingClientRect();
				if (!r) return null;
				return { x: fr.left + (r.left + r.width / 2) * S, y: fr.top + (r.top + r.height / 2) * S };
			}, WEB);
			expect(at).not.toBeNull();
			const finger = (type: string) =>
				page.evaluate(({ type, x, y }) => {
					const target = document.elementFromPoint(x, y);
					target?.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y }));
					if (type === 'click') target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
				}, { type, x: at!.x, y: at!.y });
			const opened = context.waitForEvent('page', { timeout: 2_000 }).catch(() => null);
			// The page's selection rule, read on its root: iOS answers a long press by selecting the nearest text ANYWHERE
			// (the status bar's "Live" on the owner's iPhone, event cd7cd6da), so the whole page refuses one while the
			// finger is down, and selects again after the lift.
			const pageSelect = () => page.evaluate(() => getComputedStyle(document.documentElement).webkitUserSelect || getComputedStyle(document.documentElement).userSelect);
			await finger('pointerdown');
			expect(await pageSelect(), 'the page takes a selection while a finger is down on the slide').toBe('none');
			await expect(page.locator('[data-fey-link-tip]')).toHaveText(WEB, { timeout: 3_000 });
			await finger('pointerup');
			await finger('click');
			expect(await opened, 'a press-and-hold opened a page').toBeNull();
			await expect.poll(pageSelect, { message: 'the page still refuses a selection after the lift' }).not.toBe('none');
			// The bubble goes after its time (4 s after the lift).
			await expect(page.locator('[data-fey-link-tip]')).toHaveCount(0, { timeout: 6_000 });
		});
	}

	test('the Stage (the audience window): a click on a link opens nothing @crosswidth @webkit-tablet', async ({ page, context }) => {
		test.skip(isPhone(page), 'the Stage is not offered on a phone');
		const dialog = await presentLinksSlide(page);
		const launcher = dialog.getByRole('button', { name: 'Stage' });
		test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');
		const [stage] = await Promise.all([context.waitForEvent('page'), launcher.click()]);
		await expect(stage.locator('html')).toHaveAttribute('data-stage-ready', '');
		const link = stage.locator(`#fey-film a[href="${WEB}"]`).first();
		await expect(link).toHaveCount(1);
		await expectNothingOpens(context, stage, link);
	});

	test('the exported player: safe links, every click, and a slide link moves the deck @crosswidth @webkit-tablet', async ({ page, context }, info) => {
		test.skip(isPhone(page), 'a phone has no mouse to middle- or modifier-click with');
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-safety-'));
		const src = path.join(dir, 'deck.md');
		const out = path.join(dir, 'deck.html');
		fs.writeFileSync(src, DECK);
		execFileSync(process.execPath, [path.resolve(process.cwd(), '..', 'feybon.js'), src, out, '--player'], { stdio: 'ignore', timeout: 240_000 });
		info.setTimeout(300_000);
		await page.goto(pathToFileURL(out).href);
		await expect(page.locator('html')).toHaveClass(/lp-js/);
		await page.keyboard.press('ArrowRight');
		await expect(page.locator('.lp-active a[href="tel:+15550100"]')).toHaveCount(1);
		// Scoped to the active slide: the player holds every slide.
		const links = await page.locator('.lp-active a').evaluateAll((as) => as.map((a) => ({ text: a.textContent?.trim(), href: a.getAttribute('href'), title: a.getAttribute('title'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })));
		expect(links.find((l) => l.text === 'the web page')).toEqual({ text: 'the web page', href: WEB, title: WEB, target: '_blank', rel: 'noopener noreferrer' });
		expect(links.some((l) => /^(?:http|ftp):/i.test(l.href ?? ''))).toBe(false);
		const at = page.url();
		for (const click of CLICKS) {
			const before = referers.length;
			const opened = context.waitForEvent('page', { timeout: 10_000 }).catch(() => null);
			await page.locator(`.lp-active a[href="${WEB}"]`).click(click.opts);
			const tab = await opened;
			expect(tab, `${click.name} click opened no tab`).not.toBeNull();
			await tab?.waitForLoadState('domcontentloaded');
			await expect.poll(() => referers.length, { timeout: 10_000 }).toBeGreaterThan(before);
			expect(await tab?.evaluate(() => window.opener === null), `${click.name} click left an opener`).toBe(true);
			expect(referers[referers.length - 1], `${click.name} click sent a referrer`).toBe('');
			await tab?.close();
			expect(page.url()).toBe(at);
		}
		// The slide link moves the deck to the slide that holds its target.
		await page.locator('.lp-active a[href="#1"]').click();
		await expect(page.locator('.lp-active h1')).toHaveText('Links start here');
	});
});
