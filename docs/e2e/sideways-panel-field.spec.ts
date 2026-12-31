import type { Locator, Page } from '@playwright/test';
import { NOTIFY_ACTION_EVENT } from '../src/lib/notify';
import { RENDER_NOTICES } from './storage-pin';
import { CHROME, expect, gotoStudio, openChat, openLive, openSection, openSettings, openStudioMenu, persistedSource, test } from './studio-fixture';

// ON A PHONE HELD SIDEWAYS YOU SEE THE FIELD YOU TYPE IN (#4819, the sideways block in ui/tokens.css).
//
// The keyboard leaves about 80 px of the page there, and a panel's fixed rows (title, tabs, search) took 155 px, so the
// focused field had 0 px. Each test opens a panel upright, turns the phone, types into a field and measures how much of it
// shows. The keyboard is the visual viewport set by hand, as in sheet-phone-fit.spec.ts: Chromium and WebKit with a
// phone's viewport and touch, NOT an iPhone.
//
// Failing arm: without the block, every "shows the field" test fails with most or all of the field hidden.

const SIDEWAYS = { width: 874, height: 292 };
/** What Safari leaves over the keyboard on a sideways iPhone 17 Pro (#4819). */
const VISIBLE = 83;

const sheetOf = (page: Page) => page.locator('.lx-sheet-bottom[data-state="open"]').last();

async function setVisible(page: Page, height: number | null): Promise<void> {
	await page.evaluate((h) => {
		const vv = window.visualViewport as VisualViewport;
		Object.defineProperty(vv, 'height', { configurable: true, get: () => h ?? window.innerHeight });
		vv.dispatchEvent(new Event('resize'));
	}, height);
}

async function turn(page: Page): Promise<void> {
	await page.setViewportSize(SIDEWAYS);
	await expect(sheetOf(page)).toHaveCSS('overflow-y', 'auto');
}

/** Tap the field, then raise the keyboard. */
async function typeIn(page: Page, field: Locator): Promise<void> {
	await field.tap();
	await expect(field).toBeFocused();
	await setVisible(page, VISIBLE);
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vvh').trim())).toBe(`${VISIBLE}px`);
}

/** How many px of the field you cannot see: rows of its box under the keyboard, off the screen or covered. */
const hidden = (field: Locator): Promise<number> =>
	field.evaluate((el) => {
		const r = el.getBoundingClientRect();
		const end = window.visualViewport?.height ?? window.innerHeight;
		let covered = 0;
		for (let y = Math.ceil(r.top) + 1; y < Math.floor(r.bottom) - 1; y++) {
			if (y < 0 || y >= end || !el.contains(document.elementFromPoint(r.left + r.width / 2, y))) covered++;
		}
		return covered;
	});

/** All of the field shows, a tall one too: it shrinks to the strip, so the line being typed is never outside it. */
async function expectShown(field: Locator): Promise<void> {
	await expect.poll(() => hidden(field), 'rows of the field you cannot see').toBe(0);
}

/** Deck or Slide settings at one section. The section is picked after the turn: a turn draws the panel anew, at its first. */
async function openScope(page: Page, scope: 'Deck' | 'Slide', section: string): Promise<void> {
	await page.getByRole('button', { name: CHROME.deckSettingsAt.mobileButton, exact: true }).first().click();
	await page.getByRole('button', { name: `${scope} scope` }).click();
	await turn(page);
	await openSection(page, section);
}

/** The two everyday edits a person makes in settings: each is typed over the keyboard and has to reach the saved deck. */
const EDITS: { name: string; open: (page: Page) => Promise<void>; field: (page: Page) => Locator }[] = [
	{ name: 'Deck settings, the footer', open: (page) => openScope(page, 'Deck', CHROME.deckTab.chrome), field: (page) => page.getByPlaceholder('e.g. Confidential') },
	{ name: 'Slide settings, the speaker note', open: (page) => openScope(page, 'Slide', CHROME.slideTab.notes), field: (page) => page.getByRole('textbox', { name: 'Speaker notes for this slide' }) },
];

const PANELS: { name: string; open: (page: Page) => Promise<unknown>; field: (page: Page) => Locator }[] = [
	{
		// As one list, its section headings stick to the top: none may cover the field.
		name: 'Slide settings as one list',
		open: async (page) => {
			await openScope(page, 'Slide', CHROME.slideTab.notes);
			await sheetOf(page).getByRole('radio', { name: 'List' }).or(sheetOf(page).getByRole('button', { name: /^List/ })).first().click();
		},
		field: (page) => page.getByRole('textbox', { name: 'Speaker notes for this slide' }),
	},
	{
		name: 'Slide settings, the last of the notes',
		open: (page) => openScope(page, 'Slide', CHROME.slideTab.notes),
		field: (page) => page.getByRole('textbox', { name: 'Handout for this slide' }),
	},
	{
		name: 'Slide settings, a comment',
		open: (page) => openScope(page, 'Slide', 'Comments'),
		field: (page) => page.getByRole('textbox', { name: 'New comment for this slide' }),
	},
	{ name: 'Chat', open: openChat, field: (page) => page.getByRole('textbox', { name: 'Message Mastro' }) },
	{
		name: 'the Library',
		open: async (page) => {
			await openStudioMenu(page);
			await sheetOf(page).getByRole('button', { name: /^Library/ }).click();
		},
		field: (page) => page.getByRole('textbox', { name: 'Search library' }),
	},
	{ name: 'Settings', open: openSettings, field: (page) => page.getByRole('textbox', { name: 'Search settings' }) },
	{ name: 'Live', open: openLive, field: (page) => page.getByRole('textbox', { name: 'Your name' }) },
	{
		name: 'Feedback',
		open: async (page) => {
			await openStudioMenu(page);
			await sheetOf(page).getByRole('button', { name: 'Send feedback' }).click();
		},
		field: (page) => sheetOf(page).getByRole('textbox').first(),
	},
];

test.describe('a panel on a phone held sideways @mobile @webkit-phone @gecko', () => {
	// Firefox has no phone emulation: a phone's window and touch are what it takes (`isMobile` throws there).
	test.use({
		hasTouch: true,
		isMobile: async ({ browserName }, use) => use(browserName !== 'firefox'),
		viewport: { width: 390, height: 664 },
		storageState: RENDER_NOTICES,
	});

	for (const { name, open, field } of EDITS) {
		test(`${name}: shows while you change it, and the change is saved`, async ({ page }) => {
			await gotoStudio(page);
			await open(page);
			await typeIn(page, field(page));
			await expectShown(field(page));
			await field(page).pressSequentially('Board only');
			await expectShown(field(page));
			// The keyboard's Done: the field lets go of the focus.
			await field(page).blur();
			await expect.poll(() => persistedSource(page)).toContain('Board only');
		});
	}

	for (const { name, open, field } of PANELS) {
		test(`${name}: shows the field you type in over the keyboard`, async ({ page }) => {
			await gotoStudio(page);
			await open(page);
			await turn(page);
			await typeIn(page, field(page));
			await expectShown(field(page));
		});
	}

	test('with a notice up, the field ends beside it and shows in full, keyboard down', async ({ page }) => {
		await gotoStudio(page);
		await openScope(page, 'Slide', CHROME.slideTab.notes);
		const field = page.getByRole('textbox', { name: 'Handout for this slide' });
		await expect(field).toBeVisible();
		// A notice that stays until the test ends, raised the way the app raises one.
		await page.evaluate((type) => window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message: 'Slide deleted', opts: { label: 'Undo', onClick: () => {}, duration: Number.POSITIVE_INFINITY } } })), NOTIFY_ACTION_EVENT);
		await field.tap();
		const toast = page.locator('[data-sonner-toast]').first();
		await expect(toast).toBeVisible();
		await expectShown(field);
		await expect
			.poll(async () => {
				const [f, t] = [await field.boundingBox(), await toast.boundingBox()];
				return f && t ? f.x + f.width <= t.x : null;
			})
			.toBe(true);
	});

	test('a finger on the title scrolls the panel both ways and does not close it', async ({ page, browserName }) => {
		test.skip(browserName !== 'chromium', 'only Chromium takes real touch input here');
		await gotoStudio(page);
		await openScope(page, 'Slide', CHROME.slideTab.notes);
		const sheet = sheetOf(page);
		await expect(sheet).toHaveAttribute('data-swipe-ready', '');
		const top = await sheet.evaluate((el) => el.getBoundingClientRect().top);
		const cdp = await page.context().newCDPSession(page);
		const swipe = async (from: number, to: number) => {
			const at = (y: number) => [{ x: 437, y, id: 1 }];
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
			for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + ((to - from) * i) / 8) });
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		};
		await swipe(top + 40, 4);
		await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(20);
		// The glide ends where the machine's speed puts it, and there the finger could land on a button. So the way back
		// starts from one place, with the title row still under the finger. It holds once the glide is over.
		await expect
			.poll(() =>
				sheet.evaluate(async (el) => {
					el.scrollTop = 30;
					await new Promise((r) => setTimeout(r, 200));
					return el.scrollTop;
				}),
			)
			.toBe(30);
		await swipe(top + 12, top + 170);
		await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBe(0);
		await expect(sheet).toHaveAttribute('data-state', 'open');
	});
});
