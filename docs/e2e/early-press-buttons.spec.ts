import type { Page } from '@playwright/test';
import { cardWaitsFor, early, LEAVING, middleOf, openLoading, pressedWithoutStorage, pressNothing, reloadLoading, studioInTwoParts } from './early-press-page';
import { pressAt } from './press-at';
import { expect, test, waitForStudioPaint } from './studio-fixture';

// EVERY BUTTON OF THE LOADING SCREEN KEEPS AN EARLY PRESS (src/components/studio/early-press.ts, issue #4834). On `main` all but
// Present lost it. The app's file is held until the test lets it go. The buttons are read from the page, never listed here, so a
// new one is covered, and one whose name differs in the app fails. Present's own cover: present-early-press.spec.ts.

// Up to 28 page loads in one test.
test.describe.configure({ timeout: 600_000 });
test.use({ actionTimeout: 60_000 });
const ALL = '@crosswidth @webkit-phone @webkit-tablet @gecko';

const lit = (page: Page) => page.locator('#studio-ssr-shell [data-early]');
/** The app has taken over and used what was kept. */
const started = (page: Page) => expect(early(page)).toHaveCount(0, { timeout: 60_000 });
const press = async (page: Page, name: string) => {
	const at = await middleOf(page, name);
	await pressAt(page, at.x, at.y);
};

type Kept = { name: string; x: number; y: number };
/** Each visible, enabled button of the loading screen, by the name an early press keeps. */
const buttons = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll<HTMLButtonElement>('#studio-ssr-shell button:enabled')].flatMap((b): Kept[] => {
			const r = b.getBoundingClientRect();
			return r.width ? [{ name: b.dataset.ssrDemo || b.getAttribute('aria-label') || '', x: r.x + r.width / 2, y: r.y + r.height / 2 }] : [];
		}),
	);

/** What the app pressed by itself, and which of its buttons were on already when it started. A script's events are not trusted, a finger's are. */
const watchApp = (page: Page) =>
	page.addInitScript(() => {
		const seen: string[] = [];
		(window as unknown as { __pressed: string[] }).__pressed = seen;
		for (const type of ['pointerdown', 'click'])
			document.addEventListener(type, (e) => {
				const b = !e.isTrusted && e.target instanceof HTMLButtonElement && !e.target.closest('#studio-ssr-shell') ? e.target : null;
				if (b) seen.push(`${type} ${b.dataset.demo && ['deck-switcher', 'reader-view'].includes(b.dataset.demo) ? b.dataset.demo : b.getAttribute('aria-label')}`);
			}, true);
	});
const pressed = (page: Page) => page.evaluate(() => (window as unknown as { __pressed: string[] }).__pressed);
const text = (page: Page) => page.evaluate(() => (window as unknown as { __feybonFiloProbe: () => { source: string } }).__feybonFiloProbe().source);
/** What a person can see change: open menus and sheets, the buttons that are on, the current slide, a pane folded away. */
const state = (page: Page) =>
	page.evaluate(() => {
		const app = (s: string) => [...document.querySelectorAll<HTMLElement>(s)].filter((e) => !e.closest('#studio-ssr-shell') && e.getClientRects().length);
		const name = (e: HTMLElement) => e.getAttribute('aria-label') || e.textContent?.slice(0, 40) || e.tagName;
		return JSON.stringify([app('[data-state="open"]:is([role="dialog"],[role="menu"]),[role="search"]').map(name), app('[aria-pressed="true"],[aria-expanded="true"]').map(name), app('[aria-current="true"]').map(name), app('button[aria-label^="Collapse"],button[aria-label^="Show"],button[aria-label^="Expand"]').map(name), app('input').length]);
	});

/** A new visitor each time: what one button saved must not be there for the next. */
async function fresh(page: Page, query = '') {
	await page.unrouteAll({ behavior: 'ignoreErrors' });
	await page.goto('/robots.txt');
	await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
	return openLoading(page, query);
}

const SIZES = [
	{ on: '@webkit-phone @mobile', width: 390, height: 844, stop: 'write', least: 12 },
	{ on: '@webkit-tablet @gecko', width: 820, height: 1180, stop: 'write', least: 14 },
	{ on: '@gecko', width: 1440, height: 900, stop: 'craft', least: 20 },
] as const;
for (const s of SIZES) {
	test(`${s.on} every button of the loading screen does its work once the Studio runs, ${s.width}px at ${s.stop}`, async ({ page }) => {
		await page.setViewportSize(s);
		await watchApp(page);
		await page.addInitScript((posture) => localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture })), s.stop);
		let release = await fresh(page);
		const all = await buttons(page);
		expect(all.length).toBeGreaterThanOrEqual(s.least);
		expect(all.map((b) => b.name), 'a button without a name cannot be kept').not.toContain('');
		await release();
		await waitForStudioPaint(page);
		const untouched = await state(page);
		const deck = await text(page);
		for (const b of all.filter((b) => b.name !== 'Present')) {
			await test.step(b.name, async () => {
				release = await fresh(page);
				await pressAt(page, b.x, b.y);
				if (b.name === 'Reshape slide') {
					await expect(lit(page)).toHaveCount(0);
				} else {
					await expect(lit(page), `${b.name} does not light up`).toHaveCount(1);
					await expect(page.getByText('Opens when the Studio is ready')).toBeAttached();
				}
				await release();
				await started(page);
				// Attached, not visible: Collapse preview hides it. The start is over, and the press came before it.
				await expect(page.locator('[aria-label="Live deck preview"] iframe.live').contentFrame().locator('.feybon').first()).toBeAttached({ timeout: 60_000 });
				expect(await text(page), `${b.name} changed the deck`).toBe(deck);
				const did = await pressed(page);
				if (b.name === 'Reshape slide') expect(did).toEqual([]);
				else if (did.length) {
					expect(did).toEqual([`pointerdown ${b.name}`, `click ${b.name}`]);
					// The first slide has none before it: the press lands and there is nowhere to go.
					if (b.name !== 'Previous slide') await expect.poll(() => state(page), `${b.name} was pressed and nothing changed`).not.toBe(untouched);
				} else expect(await page.locator(`[aria-label="${b.name}"][aria-pressed="true"]:visible`).count(), `${b.name} was never pressed in the app`).toBeGreaterThan(0);
			});
		}
	});
}

const share = (page: Page) => page.getByRole('dialog', { name: 'Share' });

for (const [how, act] of [
	['a press on nothing', pressNothing],
	...LEAVING,
	['a failed start', (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('astro:hydration-error')); })],
] as const) {
	test(`${ALL} ${how} forgets an early press on Share`, async ({ page }) => {
		await watchApp(page);
		const release = await openLoading(page);
		await press(page, 'Share');
		await expect(lit(page)).toHaveCount(1);
		await act(page);
		await expect(lit(page)).toHaveCount(0);
		await release();
		await started(page);
		expect(await pressed(page)).toEqual([]);
		await expect(share(page)).toHaveCount(0);
	});
}

test(`${ALL} a button pressed while the rest of the page is still on its way works`, async ({ page }) => {
	const site = await studioInTwoParts(page);
	try {
		await press(page, 'Share');
		await expect(lit(page)).toHaveAttribute('aria-label', 'Share');
		site.rest();
		await expect(share(page)).toBeVisible({ timeout: 60_000 });
	} finally {
		site.close();
	}
});

test(`${ALL} the same button pressed twice opens once, and closing it leaves it closed`, async ({ page }) => {
	await watchApp(page);
	const release = await openLoading(page);
	for (let n = 1; n <= 2; n++) {
		await press(page, 'Share');
		await expect(lit(page), `after press ${n}`).toHaveAttribute('aria-label', 'Share');
	}
	await release();
	await expect(share(page)).toBeVisible({ timeout: 60_000 });
	expect(await pressed(page)).toEqual(['pointerdown Share', 'click Share']);
	await page.keyboard.press('Escape');
	await expect(share(page)).toHaveCount(0);
});

test(`${ALL} Share, then the menu: only the menu opens`, async ({ page }) => {
	await watchApp(page);
	const release = await openLoading(page);
	const menu = (await buttons(page)).map((b) => b.name).find((n) => /^Menu$|launcher/.test(n)) ?? '';
	await press(page, 'Share');
	await press(page, menu);
	await expect(lit(page)).toHaveAttribute('aria-label', menu);
	await release();
	await started(page);
	expect(await pressed(page)).toEqual([`pointerdown ${menu}`, `click ${menu}`]);
	await expect(share(page)).toHaveCount(0);
});

test(`${ALL} Share, then Present: only Present opens`, async ({ page }) => {
	await watchApp(page);
	const release = await openLoading(page);
	await press(page, 'Share');
	await press(page, 'Present');
	await expect(page.getByText('Loading Present…', { exact: true })).toBeVisible();
	await release();
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible({ timeout: 60_000 });
	expect(await pressed(page)).toEqual([]);
});

for (const [what, query] of [['a live-session link', '#live=probe'], ['a lesson link', '?lesson=probe']] as const) {
	test(`@crosswidth ${what} keeps no early press on Share`, async ({ page }) => {
		const release = await openLoading(page, query);
		await press(page, 'Share');
		await expect(lit(page)).toHaveCount(0);
		await release();
		await started(page);
		await expect(share(page)).toHaveCount(0);
	});
}

test('@gecko @webkit-tablet with an early press waiting, Tab still moves the focus and forgets the press', async ({ page }) => {
	const release = await openLoading(page);
	await press(page, 'Share');
	await expect(lit(page)).toHaveCount(1);
	expect(await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))), 'Tab was swallowed').toBe(true);
	await expect(lit(page)).toHaveCount(0);
	await release();
	await started(page);
	await expect(share(page)).toHaveCount(0);
});

test(`${ALL} on a return visit Next goes on from the slide you left`, async ({ page }) => {
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	const slide = (n: number) => page.getByRole('button', { name: new RegExp(`^Slide ${n}\\b`) }).first();
	await slide(3).click();
	await expect(slide(3)).toHaveAttribute('aria-current', 'true');
	const release = await reloadLoading(page);
	await press(page, 'Next slide');
	await release();
	await expect(slide(4)).toHaveAttribute('aria-current', 'true', { timeout: 60_000 });
});

test(`${ALL} a slide map left on is not closed by an early press on its button, which the loading screen draws off`, async ({ page }) => {
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	const map = page.locator('[data-studio-root] button[aria-label="Slide map"]:visible');
	await map.click();
	await expect(map).toHaveAttribute('aria-pressed', 'true');
	const release = await reloadLoading(page);
	await press(page, 'Slide map');
	await release();
	await started(page);
	await waitForStudioPaint(page);
	await expect(map).toHaveAttribute('aria-pressed', 'true');
});

/** A saved deck this tab has to read from storage that has not answered yet. */
const waitingForStorage = (page: Page) =>
	pressedWithoutStorage(page, async (tab) => {
		await press(tab, 'Share');
		await expect(lit(tab)).toHaveCount(1);
	});
const waiting = (page: Page) => page.evaluate(() => window.__studioEarly?.name);
/** The app's own button, lit while the press waits. */
const litInApp = (page: Page) => page.locator('[data-early]:not(#studio-ssr-shell *)');

test('@gecko @webkit-tablet a press that waits for the deck is forgotten by a tap in the Studio itself', async ({ page }) => {
	const tab = await waitingForStorage(page);
	expect(await waiting(tab)).toBe('Share');
	await expect(litInApp(tab)).toHaveAttribute('aria-label', 'Share');
	await tab.locator('[data-studio-root] button[aria-label="Search or run ⌘K, command palette"]:visible').click();
	expect(await waiting(tab)).toBe('');
	await expect(litInApp(tab)).toHaveCount(0);
	await expect(share(tab)).toHaveCount(0);
});

test('@gecko @webkit-tablet storage that never answers ends an early press on Share after 20 s', async ({ page }) => {
	const tab = await waitingForStorage(page);
	await tab.clock.runFor(15_000);
	expect(await waiting(tab)).toBe('Share');
	await expect(litInApp(tab)).toHaveAttribute('aria-label', 'Share');
	expect(await litInApp(tab).evaluate((b) => getComputedStyle(b).boxShadow), 'its light can be seen').toContain('inset');
	await tab.clock.runFor(6_000);
	expect(await waiting(tab)).toBe('');
	await expect(litInApp(tab)).toHaveCount(0);
	await expect(share(tab)).toHaveCount(0);
});

test(`${ALL} the first-visit card waits while what the press opened is open`, async ({ page }) => {
	await cardWaitsFor(page, () => press(page, 'Share'), share(page));
});

test(`${ALL} the reader view button works on a deck with one view, where the app's button has another name`, async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ lensDefaults: false })));
	await watchApp(page);
	const release = await openLoading(page);
	await press(page, 'Reader view: Full deck');
	await release();
	await started(page);
	await expect.poll(() => pressed(page)).toEqual(['pointerdown reader-view', 'click reader-view']);
	await expect(page.getByRole('button', { name: 'Add a reader view' }).filter({ visible: true })).toBeVisible();
});

test(`${ALL} an early press on Share works on an empty deck`, async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'empty', title: 'Empty', builtin: false }]));
		localStorage.setItem('feybon-studio-src-empty', JSON.stringify(''));
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'empty', slideIndex: 0 }));
	});
	const release = await openLoading(page);
	await press(page, 'Share');
	await release();
	await expect(share(page)).toBeVisible({ timeout: 60_000 });
});

test('@webkit-phone @mobile a phone left on the text goes to the preview an early press asked for', async ({ page }) => {
	const on = (name: string) => page.locator(`[data-studio-root] [aria-label="${name}"][aria-pressed="true"]:visible`);
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	await page.locator('[data-studio-root] [aria-label="Markdown source"]:visible').click();
	await expect(on('Markdown source')).toHaveCount(1);
	await watchApp(page);
	const release = await reloadLoading(page);
	await press(page, 'Preview');
	await release();
	await started(page);
	await expect(on('Preview')).toHaveCount(1);
	expect(await pressed(page)).toEqual(['pointerdown Preview', 'click Preview']);
});

test('@webkit-phone a phone on its side has no button to press yet, and a tap opens nothing', async ({ page }) => {
	await page.setViewportSize({ width: 844, height: 390 });
	await watchApp(page);
	const release = await openLoading(page);
	expect(await buttons(page)).toEqual([]);
	await pressAt(page, 400, 200);
	await release();
	await started(page);
	await waitForStudioPaint(page);
	expect(await pressed(page)).toEqual([]);
});
