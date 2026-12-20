import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BrowserContext, Frame, Page } from '@playwright/test';
import { enterPresent, expect, gotoStudio, isPhone, LIVE_PREVIEW, railButtons, setEditorContent, test, typeDeck } from './studio-fixture';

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

const WEB = 'https://example.com/lattice';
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
	const before = referers.length;
	const opened = context.waitForEvent('page', { timeout: 10_000 }).catch(() => null);
	await frame.locator(`a[href="${WEB}"]`).click(click.opts);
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

/** Every click opens the page in a new tab with no opener and no referrer, and the deck stays where it was. */
async function expectSafeOpens(page: Page, context: BrowserContext, frame: Frame, referers: string[]) {
	const at = page.url();
	for (const click of CLICKS) {
		const got = await clickWeb(context, frame, referers, click);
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
	await expect(frame.locator('section[data-lattice-slide]').first()).toBeAttached();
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

/** No click of any kind on `link` opens a page, and `page` stays where it is. */
async function expectNothingOpens(context: BrowserContext, page: Page, link: ReturnType<Page['locator']>) {
	const at = page.url();
	for (const click of CLICKS) {
		const opened = context.waitForEvent('page', { timeout: 2_000 }).catch(() => null);
		await link.click({ ...click.opts, force: true });
		expect(await opened, `a ${click.name} click opened a page`).toBeNull();
		expect(page.url()).toBe(at);
	}
}

test.describe('deck links', () => {
	let referers: string[];
	// The Stage test opens no web page, so it routes nothing: with a context route active, the Stage window (an
	// `about:blank` popup the console writes into) never set `data-stage-ready` in Chromium (measured 2026-12-18, three
	// runs of three), and without one it does. Only the tests that open a web page route the example hosts.
	test.beforeEach(async ({ context }, info) => {
		if (!info.title.includes('the Stage')) referers = await stubWeb(context);
	});

	test('the Playground preview: safe links, opened safely by every click @crosswidth @webkit-tablet', async ({ page, context }) => {
		test.skip(isPhone(page), 'a phone has no mouse to middle- or modifier-click with');
		await page.addInitScript((s) => {
			try {
				localStorage.setItem('lattice-docs-pg-source', s);
			} catch {}
		}, DECK);
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		const host = page.locator('#preview');
		await expect(page.frameLocator('#preview').locator('a[href="tel:+15550100"]')).toHaveCount(1, { timeout: 40_000 });
		const frame = (await (await host.elementHandle())?.contentFrame()) as Frame;
		await expectSafeLinks(frame);
		await expectSafeOpens(page, context, frame, referers);
	});

	// THE STUDIO'S OWN PREVIEW. Its slide box is pointer-events-none (a swipe or a pinch over the slide is the shell's), so
	// no tap ever reached the frame's link guard: a link there was dead on every device, and a press-and-hold on an
	// iPhone selected the shell's text (the owner on a real iPhone, 2026-12-20, command center event b8f24f80). The
	// holder now hit-tests the tap into the scaled frame (link-host.js). A tap at the link's SCREEN position, by mouse
	// or by touch, opens it the safe way; a slide link moves the deck; a press-and-hold shows the real address.
	test('the Studio preview: a tap on a link opens it safely, and a press-and-hold shows its address @crosswidth @webkit-tablet', async ({ page, context }, info) => {
		await gotoStudio(page);
		await typeDeck(page, ['---', 'marp: true', '---', '', '# The first slide', '', '- [an email](mailto:team@example.com)', '', '---', '', '# Links here', '', `- [the web page](${WEB})`, '- [to slide one](#1)', ''].join('\n'));
		const frame = page.frameLocator(LIVE_PREVIEW);
		await expect(frame.locator(`a[href="${WEB}"]`)).toHaveCount(1, { timeout: 30_000 });
		/** The screen point at the middle of the link with this address, through the frame's scale. */
		const centerOf = (href: string) =>
			page.evaluate((h) => {
				const fr = document.querySelector('[aria-label="Live deck preview"] iframe.live') as HTMLIFrameElement;
				const r = (fr.contentDocument?.querySelector(`a[href="${h}"]`) as HTMLElement).getBoundingClientRect();
				const box = fr.getBoundingClientRect();
				const S = box.width / fr.offsetWidth;
				return { x: box.left + (r.left + r.width / 2) * S, y: box.top + (r.top + r.height / 2) * S };
			}, href);
		// By touch where the project models a touchscreen (the click a tap synthesizes is what the holder reads), else by mouse.
		const tap = async (at: { x: number; y: number }) => (info.project.use.hasTouch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
		// A tap on the web link: a new tab, no opener, no referrer, and the Studio stays where it was.
		const at = page.url();
		const before = referers.length;
		const opened = context.waitForEvent('page', { timeout: 10_000 }).catch(() => null);
		await tap(await centerOf(WEB));
		const tab = await opened;
		expect(tab, 'a tap on the link opened no tab').not.toBeNull();
		await tab?.waitForLoadState('domcontentloaded');
		await expect.poll(() => referers.length, { timeout: 10_000 }).toBeGreaterThan(before);
		expect(tab?.url()).toBe(WEB);
		expect(await tab?.evaluate(() => window.opener === null)).toBe(true);
		expect(referers[referers.length - 1]).toBe('');
		await tab?.close();
		expect(page.url()).toBe(at);
		// A tap on a slide link moves the deck to that slide.
		await tap(await centerOf('#1'));
		await expect(frame.locator('h1')).toHaveText('The first slide', { timeout: 15_000 });
		// A press-and-hold by touch shows the link's real address, and opens nothing. Last: a scripted press leaves the
		// holder's press point behind, and WebKit's scripted tap sends no pointerdown to replace it.
		const hold = await centerOf('mailto:team@example.com');
		const held = context.waitForEvent('page', { timeout: 2_000 }).catch(() => null);
		await page.evaluate(({ x, y }) => {
			const holder = (document.querySelector('[aria-label="Live deck preview"]') as HTMLElement).closest('[data-slide-frame]')?.parentElement as HTMLElement;
			holder.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: x, clientY: y }));
		}, hold);
		await expect(page.locator('[data-link-tip]')).toHaveText('team@example.com', { timeout: 3_000 });
		await page.evaluate(() => {
			const holder = (document.querySelector('[aria-label="Live deck preview"]') as HTMLElement).closest('[data-slide-frame]')?.parentElement as HTMLElement;
			holder.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7 }));
		});
		expect(await held, 'a press-and-hold opened a page').toBeNull();
	});

	// Present's slide card is pointer-events-none by design (PresentOverlay.tsx: a tap or swipe moves the deck, and
	// in-slide links do not fire in the delivery view). So the claim here is that it DRAWS the same safe links, and that
	// no click on one opens anything or moves the console off the deck.
	test('the Present dialog: the same safe links, and a click opens nothing @crosswidth @webkit-tablet', async ({ page, context }) => {
		test.skip(isPhone(page), 'a phone has no mouse to middle- or modifier-click with');
		await presentLinksSlide(page);
		const host = page.locator('[aria-label="Presented slide"] iframe.live');
		await expect(page.frameLocator('[aria-label="Presented slide"] iframe.live').locator('a[href="tel:+15550100"]')).toHaveCount(1, { timeout: 30_000 });
		const frame = (await (await host.elementHandle())?.contentFrame()) as Frame;
		await expectSafeLinks(frame);
		await expectNothingOpens(context, page, frame.locator(`a[href="${WEB}"]`));
	});

	test('the Stage (the audience window): a click on a link opens nothing @crosswidth @webkit-tablet', async ({ page, context }) => {
		test.skip(isPhone(page), 'the Stage is not offered on a phone');
		const dialog = await presentLinksSlide(page);
		const launcher = dialog.getByRole('button', { name: 'Stage' });
		test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');
		const [stage] = await Promise.all([context.waitForEvent('page'), launcher.click()]);
		await expect(stage.locator('html')).toHaveAttribute('data-stage-ready', '');
		const link = stage.locator(`#latt-film a[href="${WEB}"]`).first();
		await expect(link).toHaveCount(1);
		await expectNothingOpens(context, stage, link);
	});

	test('the exported player: safe links, every click, and a slide link moves the deck @crosswidth @webkit-tablet', async ({ page, context }, info) => {
		test.skip(isPhone(page), 'a phone has no mouse to middle- or modifier-click with');
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-safety-'));
		const src = path.join(dir, 'deck.md');
		const out = path.join(dir, 'deck.html');
		fs.writeFileSync(src, DECK);
		execFileSync(process.execPath, [path.resolve(process.cwd(), '..', 'lattice.js'), src, out, '--player'], { stdio: 'ignore', timeout: 240_000 });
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
