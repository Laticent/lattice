// @critical: present: details and narration
import type { Page, Route } from '@playwright/test';
import { pressAt } from './press-at';
import { deckSwitcher, expect, test, waitForStudioPaint } from './studio-fixture';

// A PRESS ON PRESENT WHILE THE LOADING SCREEN IS UP is kept (src/components/studio/early-press.ts). The loading screen draws
// the app's buttons and is inert, so on `main` the press is lost: on a phone, for the first seconds of every visit.
// The app's own file is held until the test lets it go, so the loading screen is up for as long as the test needs: the wait
// is for that state, never a duration (HARD RULE #32). A finger where the project has touch: WebKit sends no `click` for a
// finger on an inert layer, so a mouse alone would pass a build that no iPhone could use.

async function hold(page: Page, file: RegExp) {
	const held: Route[] = [];
	let open = false;
	await page.route(file, (route) => (open ? route.continue() : held.push(route)));
	return async () => {
		open = true;
		for (const r of held.splice(0)) await r.continue();
	};
}
const holdApp = (page: Page) => hold(page, /\/_astro\/StudioIsland\.[^/]*\.js/);
// Eight browsers at once on four cores held one menu click for more than the usual 15 s.
test.describe.configure({ timeout: 120_000 });
test.use({ actionTimeout: 60_000 });
const holdPresent = (page: Page) => hold(page, /\/_astro\/PresentOverlay\.[^/]*\.js/);

const cover = (page: Page) => page.getByText('Loading Present…', { exact: true });
const early = (page: Page) => page.locator('#studio-early');
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel opening Present' });
const present = (page: Page) => page.getByRole('dialog', { name: 'Present' });

/** The middle of one of the loading screen's buttons. They are inert, so no click helper can reach one. */
async function middleOf(page: Page, name: string) {
	const boxes = page.locator(`#studio-ssr-shell [aria-label="${name}"]`);
	await expect(boxes.filter({ visible: true }).first()).toBeAttached();
	const b = await boxes.filter({ visible: true }).first().boundingBox();
	if (!b) throw new Error(`the loading screen shows no ${name}`);
	return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** The "still loading" bar comes 20 s after the page and ends a kept press. Its delay is a CSS animation: stop that clock, or a
 *  loaded runner decides the test. */
const pauseLateBar = (page: Page) =>
	expect
		.poll(() => page.evaluate(() => {
			const late = document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'studio-late');
			for (const a of late) a.pause();
			return late.length;
		}))
		.toBe(1);
async function openLoading(page: Page, query = '') {
	const release = await holdApp(page);
	await page.goto(`/studio/${query}`, { waitUntil: 'commit' });
	await expect(early(page)).toBeAttached();
	await pauseLateBar(page);
	return release;
}
async function pressPresent(page: Page) {
	const at = await middleOf(page, 'Present');
	await pressAt(page, at.x, at.y);
}
/** The app has started, and Present did not open. The app takes the loading screen's cover away in the step that would have opened it. */
async function expectStartedWithoutPresent(page: Page) {
	await expect(early(page)).toHaveCount(0, { timeout: 60_000 });
	await expect(present(page)).toHaveCount(0);
	await expect(cover(page)).toHaveCount(0);
}
const ALL = '@crosswidth @webkit-phone @webkit-tablet @gecko';

test(`${ALL} a press on Present before the Studio has started shows the cover at once and opens Present`, async ({ page }) => {
	const release = await openLoading(page);
	await expect(cover(page)).toBeHidden();
	await pressPresent(page);
	await expect(cover(page)).toBeVisible();
	// The impatient second one, on the same spot, changes nothing.
	const at = await middleOf(page, 'Present');
	await pressAt(page, at.x, at.y);
	await expect(cover(page)).toBeVisible();
	await release();
	await expect(present(page)).toBeVisible({ timeout: 60_000 });
	await expect(cover(page)).toHaveCount(0);
	// Used once: Present closes and stays closed.
	await page.keyboard.press('Escape');
	await expect(present(page)).toHaveCount(0);
});

for (const [how, act] of [
	['Cancel', async (page: Page) => { const b = await cancel(page).boundingBox(); await pressAt(page, (b?.x ?? 0) + 8, (b?.y ?? 0) + 8); }],
	['Escape', (page: Page) => page.keyboard.press('Escape')],
	['Tab and Enter', async (page: Page) => { await page.keyboard.press('Tab'); await expect(cancel(page)).toBeFocused(); await page.keyboard.press('Enter'); }],
	['leaving the tab', (page: Page) => page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); Object.defineProperty(document, 'hidden', { value: false, configurable: true }); })],
	['leaving the page', (page: Page) => page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); })],
	['the "still loading" bar', async (page: Page) => {
		// Its 20 s are a CSS delay: move that animation on instead of waiting.
		await page.evaluate(() => { for (const a of document.getAnimations()) if ((a as CSSAnimation).animationName === 'studio-late') { a.currentTime = 20_050; a.play(); } });
		await expect(page.getByText('The Studio is still loading.')).toBeVisible();
	}],
] as const) {
	test(`${ALL} ${how} drops an early press`, async ({ page }) => {
		const release = await openLoading(page);
		await pressPresent(page);
		await expect(cover(page)).toBeVisible();
		await act(page);
		await expect(cover(page)).toBeHidden();
		await release();
		await expectStartedWithoutPresent(page);
	});
}

test(`@gecko @webkit-tablet a finger that lands on Cancel counts, though the Studio starts before it lifts`, async ({ page }) => {
	const release = await openLoading(page);
	await pressPresent(page);
	const b = await cancel(page).boundingBox();
	await page.mouse.move((b?.x ?? 0) + 8, (b?.y ?? 0) + 8);
	await page.mouse.down();
	await release();
	await expectStartedWithoutPresent(page);
	await page.mouse.up();
	await expect(present(page)).toHaveCount(0);
});

test(`${ALL} a tap the browser ends with a cancel on the spot opens Present, and a long press it cancels does not`, async ({ page }) => {
	const release = await openLoading(page);
	const at = await middleOf(page, 'Present');
	// No driver can make a browser cancel a tap, so the two events are sent as the iPhone Simulator reported them.
	const canceled = (held: number) =>
		page.evaluate(([x, y, ms]) => {
			const send = (type: string, timeStamp: number) => {
				const e = new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, isPrimary: true, pointerType: 'touch' });
				Object.defineProperty(e, 'timeStamp', { value: timeStamp });
				document.body.dispatchEvent(e);
			};
			send('pointerdown', 1000);
			send('pointercancel', 1000 + ms);
		}, [at.x, at.y, held] as const);
	await canceled(700);
	await expect(cover(page)).toBeHidden();
	await canceled(187);
	await expect(cover(page)).toBeVisible();
	await release();
	await expect(present(page)).toBeVisible({ timeout: 60_000 });
});

test(`${ALL} a press elsewhere, and a slide off the button, do nothing`, async ({ page }) => {
	const release = await openLoading(page);
	const share = await middleOf(page, 'Share');
	await pressAt(page, share.x, share.y);
	await expect(cover(page)).toBeHidden();
	const at = await middleOf(page, 'Present');
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await page.mouse.move(at.x, at.y + 200);
	await page.mouse.up();
	await expect(cover(page)).toBeHidden();
	await release();
	await expectStartedWithoutPresent(page);
});

for (const [what, query] of [['a live-session link', '#live=probe'], ['a lesson link', '?lesson=probe']] as const) {
	test(`@crosswidth ${what} keeps no early press`, async ({ page }) => {
		const release = await openLoading(page, query);
		await pressPresent(page);
		await expect(cover(page)).toBeHidden();
		await release();
		await expect(early(page)).toHaveCount(0, { timeout: 60_000 });
		await expect(present(page)).toHaveCount(0);
	});
}

test('the loading screen shows no Present button at 740 px or on a phone held sideways, and a press there does nothing', async ({ page }) => {
	for (const size of [{ width: 740, height: 900 }, { width: 844, height: 390 }]) {
		await page.setViewportSize(size);
		const release = await openLoading(page);
		const shown = await page.locator('#studio-ssr-shell [aria-label="Present"]').filter({ visible: true }).count();
		test.info().annotations.push({ type: 'Present buttons', description: `${size.width}x${size.height}: ${shown}` });
		if (!shown) {
			await page.mouse.click(size.width - 60, 24);
			await expect(cover(page)).toBeHidden();
		}
		await release();
		await expect(early(page)).toHaveCount(0, { timeout: 60_000 });
		await page.unrouteAll({ behavior: 'ignoreErrors' });
	}
});

test(`${ALL} when the Studio's file never loads, the cover goes, so nothing hides what the page says`, async ({ page }) => {
	const aborted: Route[] = [];
	let failing = false;
	await page.route(/\/_astro\/StudioIsland\.[^/]*\.js/, (route) => (failing ? route.abort() : aborted.push(route)));
	await page.goto('/studio/', { waitUntil: 'commit' });
	await expect(early(page)).toBeAttached();
	await pauseLateBar(page);
	await pressPresent(page);
	await expect(cover(page)).toBeVisible();
	failing = true;
	for (const r of aborted.splice(0)) await r.abort();
	await expect(cover(page)).toBeHidden({ timeout: 60_000 });
});

test(`${ALL} on a return visit Present opens on the slide you left`, async ({ page }) => {
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	await page.getByRole('button', { name: /^Slide 3\b/ }).first().click();
	await expect(page.getByRole('button', { name: /^Slide 3\b/ }).first()).toHaveAttribute('aria-current', 'true');
	const release = await holdApp(page);
	await page.reload({ waitUntil: 'commit' });
	await expect(early(page)).toBeAttached();
	await pauseLateBar(page);
	await pressPresent(page);
	await expect(cover(page)).toBeVisible();
	await release();
	await expect(present(page)).toBeVisible({ timeout: 60_000 });
	await expect(present(page).getByText('3 / 6', { exact: true }).first()).toBeAttached();
});

/** A saved deck the start cache does not hold, so a new tab on it has to read it. */
async function deckToRead(page: Page) {
	const start = async (layout: string) => {
		await deckSwitcher(page).click();
		await page.getByRole('menuitem', { name: 'New deck' }).click();
		await page.getByRole('button', { name: `Insert ${layout} —` }).first().click();
		await expect(deckSwitcher(page)).toContainText('1 page');
	};
	await page.addInitScript(() => localStorage.setItem('feybon-deck-storage', 'vault'));
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	await start('title');
	const id = new URL(page.url()).searchParams.get('deck');
	expect(id).toBeTruthy();
	await start('big-number');
	await expect.poll(() => new URL(page.url()).searchParams.get('deck')).not.toBe(id);
	// Saved, and the start cache holds the second deck.
	await page.reload();
	await waitForStudioPaint(page);
	return id;
}

test('@gecko @webkit-tablet a deck this tab has not read yet is presented itself, never its placeholder', async ({ page, context }) => {
	test.setTimeout(180_000);
	const id = await deckToRead(page);
	const tab = await context.newPage();
	const release = await openLoading(tab, `?deck=${id}`);
	await pressPresent(tab);
	await release();
	await expect(present(tab)).toBeVisible({ timeout: 60_000 });
	await expect(present(tab).locator('iframe').first().contentFrame().getByText('Deck title goes here').first()).toBeVisible();
});

test('@gecko @webkit-tablet storage that never answers ends an early press after 20 s, so the cover does not stay', async ({ page, context }) => {
	test.setTimeout(180_000);
	const id = await deckToRead(page);
	const tab = await context.newPage();
	await tab.clock.install();
	await tab.addInitScript(() => {
		IDBFactory.prototype.open = () => new EventTarget() as IDBOpenDBRequest;
	});
	const release = await openLoading(tab, `?deck=${id}`);
	await pressPresent(tab);
	await release();
	// The page's own 20 s limit is paused, and it ends when the app takes over: only the app's limit is left.
	await expect(tab.locator('astro-island[component-url*="/StudioIsland."]')).not.toHaveAttribute('ssr', /.*/, { timeout: 60_000 });
	await tab.clock.runFor(15_000);
	await expect(cover(tab)).toBeVisible();
	await tab.clock.runFor(6_000);
	await expect(cover(tab)).toBeHidden();
	await expect(present(tab)).toHaveCount(0);
});

test('an empty deck says what is missing, as a press on Present does', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('feybon-notices', 'record'));
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expect(deckSwitcher(page)).toContainText('Untitled');
	const id = new URL(page.url()).searchParams.get('deck');
	const release = await openLoading(page, `?deck=${id}`);
	await pressPresent(page);
	await release();
	await expectStartedWithoutPresent(page);
	await expect.poll(() => page.evaluate(() => (window as unknown as { __feybonNotices?: { message: string }[] }).__feybonNotices?.map((n) => n.message) ?? [])).toContain('Add a slide to present.');
});

test(`${ALL} the first-visit card waits while Present is open, and comes once it closes`, async ({ page }) => {
	await page.clock.install();
	const release = await openLoading(page, '?welcome=1');
	await pressPresent(page);
	await release();
	await expect(present(page)).toBeVisible({ timeout: 60_000 });
	await page.clock.runFor(5000);
	const card = page.getByRole('dialog', { name: 'Welcome to Feybon' });
	await expect(card).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(present(page)).toHaveCount(0);
	await page.clock.runFor(1000);
	await expect(card).toBeVisible({ timeout: 60_000 });
});

test('@mobile @webkit-phone once the Studio runs, one press opens Present once, with the loading screen still in the page', async ({ page }) => {
	// A deck of one's own reopens in Compose on a phone, which draws no live slide: the loading screen's node then stays, hidden.
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await page.getByRole('button', { name: 'Insert title —' }).first().click();
	await expect.poll(() => page.evaluate(() => localStorage.getItem('feybon-studio-deck-index') ?? '')).toContain('Deck title goes here');
	await page.reload();
	await expect(early(page)).toHaveCount(0, { timeout: 60_000 });
	const button = page.locator('button[aria-label="Present"]:visible').filter({ hasText: 'Present' }).last();
	const b = await button.boundingBox();
	test.info().annotations.push({ type: 'loading screen in the page', description: String(await page.locator('#studio-ssr-shell').count()) });
	await pressAt(page, (b?.x ?? 0) + (b?.width ?? 0) / 2, (b?.y ?? 0) + (b?.height ?? 0) / 2);
	await expect(present(page)).toBeVisible({ timeout: 60_000 });
	await page.keyboard.press('Escape');
	await expect(present(page)).toHaveCount(0);
});

for (const mode of ['light', 'dark'] as const) {
	test(`${ALL} the two covers are the same picture, ${mode}`, async ({ page }) => {
		await page.addInitScript((m) => localStorage.setItem('feybon-docs-mode', m), mode);
		await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
		await holdPresent(page);
		const release = await openLoading(page);
		await pressPresent(page);
		await expect(cover(page)).toBeVisible();
		await page.mouse.move(0, 0);
		// WebKit takes no screenshot while a file of the page is held (it waits for the fonts, and those for the load), so there the
		// place and every computed style of each part are compared instead. The other two compare pixels as well.
		const pixels = page.context().browser()?.browserType().name() !== 'webkit';
		const look = async (name: string) => {
			if (pixels) await page.evaluate(() => document.fonts.ready);
			const parts = await cancel(page).evaluate((button) => [button, button.previousElementSibling, button.parentElement, button.parentElement?.parentElement].map((el) => {
				if (!el) return null;
				const { x, y, width, height } = el.getBoundingClientRect();
				const css = getComputedStyle(el); // `--*` draws nothing itself, and WebKit words a zero minimum by the parent's display
				return { x, y, width, height, css: [...css].filter((k) => !/^(--|min-)/.test(k)).map((k) => `${k}: ${css.getPropertyValue(k)}`) };
			}));
			return { parts, shot: pixels ? (await page.screenshot({ path: test.info().outputPath(name) })).toString('base64') : '' };
		};
		const before = await look('loading-screen.png');
		await release();
		await expect(early(page)).toHaveCount(0, { timeout: 60_000 });
		await expect(cover(page)).toBeVisible();
		const after = await look('app.png');
		expect(after.parts).toEqual(before.parts);
		expect(after.shot === before.shot, 'the pixels changed when the app took over').toBe(true);
		const box = await cancel(page).boundingBox();
		if (test.info().project.use.hasTouch) expect(box?.height).toBeGreaterThanOrEqual(44);
	});
}
