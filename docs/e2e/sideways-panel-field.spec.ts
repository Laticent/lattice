import type { Locator, Page } from '@playwright/test';
import { NOTIFY_ACTION_EVENT } from '../src/lib/notify';
import { ONE_LINE, SIDEWAYS, setVisible } from './phone-keyboard';
import { RENDER_NOTICES } from './storage-pin';
import { CHROME, expect, gotoStudio, openSection, openSettings, persistedByPrefix, persistedSource, test } from './studio-fixture';

// ON A PHONE HELD SIDEWAYS YOU SEE THE FIELD YOU TYPE IN (#4819, the sideways block in ui/tokens.css).
//
// The keyboard and Safari's bar over it leave about 60 px of the page there, or 16 px with a second tab open, and a panel's
// fixed rows (title, tabs, search) took 155 px, so the focused field had 0 px. Every panel's every field, upright and sideways, is
// panel-field-in-view.spec.ts; here are the edits a person makes, the button beside a field, a notice, and the finger. Each test opens a panel upright, turns the phone, types into a field and measures how much of it
// shows. The keyboard is simulated (phone-keyboard.ts): Chromium and WebKit with a
// phone's viewport and touch, NOT an iPhone.
//
// Failing arm: without the block, every "shows the field" test fails with most or all of the field hidden.

/** What a sideways iPhone 17 Pro reports as visible over the keyboard: about 60 px, and 16 px once Safari shows its row of tabs. */
const ONE_TAB = 60;
const TWO_TABS = 16;

const sheetOf = (page: Page) => page.locator('.lx-sheet-bottom[data-state="open"]').last();

async function turn(page: Page): Promise<void> {
	await page.setViewportSize(SIDEWAYS);
	await expect(sheetOf(page)).toHaveCSS('overflow-y', 'auto');
}

/** Tap the field, then raise the keyboard. */
async function typeIn(page: Page, field: Locator): Promise<void> {
	await field.tap();
	await expect(field).toBeFocused();
	await setVisible(page, ONE_TAB);
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vvh').trim())).toBe(`${ONE_TAB}px`);
}

/** How many px of the field you cannot see: rows of its box under the keyboard, off the screen or covered. With `line`, only
 *  the rows of the line of text in the middle of the box count, and they may reach down to Safari's bar. */
const hidden = (field: Locator, line = 0): Promise<number> =>
	field.evaluate((el, floor) => {
		const r = el.getBoundingClientRect();
		const end = Math.max(floor, window.visualViewport?.height ?? window.innerHeight);
		const half = floor ? Math.min(9, r.height / 2) : r.height / 2;
		const mid = (r.top + r.bottom) / 2;
		let covered = 0;
		for (let y = Math.ceil(mid - half) + 1; y < Math.floor(mid + half) - 1; y++) {
			if (y < 0 || y >= end || !el.contains(document.elementFromPoint(r.left + r.width / 2, y))) covered++;
		}
		return covered;
	}, line);

/** All of the field shows, a tall one too: it shrinks to the strip, so the line being typed is never outside it. */
async function expectShown(field: Locator): Promise<void> {
	await expect.poll(() => hidden(field), 'rows of the field you cannot see').toBe(0);
	await expectFits(field.page());
}

/** A second tab leaves 16 px: the line being typed shows whole, and a tall field is one line tall, so that line is its last. */
async function expectLineShown(field: Locator): Promise<void> {
	await setVisible(field.page(), TWO_TABS);
	await expect.poll(() => hidden(field, ONE_LINE), 'rows of the line you type that you cannot see').toBe(0);
	await expect.poll(() => field.evaluate((el) => el.clientHeight - Number.parseFloat(getComputedStyle(el).lineHeight)), 'px around the one line').toBeGreaterThanOrEqual(0);
	await expectFits(field.page());
	await setVisible(field.page(), ONE_TAB);
}

/** Nothing in the panel is wider than the phone. */
async function expectFits(page: Page): Promise<void> {
	await expect.poll(() => sheetOf(page).evaluate((el) => el.scrollWidth - el.clientWidth), 'px the panel is wider than the phone').toBe(0);
}

/** Deck or Slide settings at one section. The section is picked after the turn: a turn draws the panel anew, at its first. */
async function openScope(page: Page, scope: 'Deck' | 'Slide', section: string): Promise<void> {
	await page.getByRole('button', { name: CHROME.deckSettingsAt.mobileButton, exact: true }).first().click();
	const button = page.getByRole('button', { name: `${scope} scope` });
	if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
	await turn(page);
	await openSection(page, section);
}

/** A notice that stays until the test ends, raised the way the app raises one. */
const raiseNotice = (page: Page) =>
	page.evaluate((type) => window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message: 'Slide deleted', opts: { label: 'Undo', onClick: () => {}, duration: Number.POSITIVE_INFINITY } } })), NOTIFY_ACTION_EVENT);

/** A comment typed into the Slide settings, not added yet, and the button that adds it. */
async function typeComment(page: Page, height: number): Promise<{ field: Locator; add: Locator }> {
	await gotoStudio(page);
	await openScope(page, 'Slide', 'Comments');
	const field = page.getByRole('textbox', { name: 'New comment for this slide' });
	await typeIn(page, field);
	await field.pressSequentially('Check this number');
	await setVisible(page, height);
	return { field, add: sheetOf(page).getByRole('button', { name: 'Add comment', exact: true }) };
}

/** The comment is saved, and the field is empty for the next one. */
async function expectAdded(page: Page, field: Locator): Promise<void> {
	await expect(field).toHaveValue('');
	await expect.poll(() => persistedByPrefix(page, 'comments')).toContain('Check this number');
}

/** The two everyday edits a person makes in settings: each is typed over the keyboard and has to reach the saved deck. */
const EDITS: { name: string; open: (page: Page) => Promise<void>; field: (page: Page) => Locator }[] = [
	{ name: 'Deck settings, the footer', open: (page) => openScope(page, 'Deck', CHROME.deckTab.chrome), field: (page) => page.getByPlaceholder('e.g. Confidential') },
	{ name: 'Slide settings, the speaker note', open: (page) => openScope(page, 'Slide', CHROME.slideTab.notes), field: (page) => page.getByRole('textbox', { name: 'Speaker notes for this slide' }) },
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
			await expectLineShown(field(page));
			await field(page).pressSequentially('Board only');
			await expectShown(field(page));
			await expectLineShown(field(page));
			// The keyboard's Done: the field lets go of the focus.
			await field(page).blur();
			await expect.poll(() => persistedSource(page)).toContain('Board only');
		});
	}

	for (const height of [ONE_TAB, TWO_TABS]) {
		test(`a button next to the field takes the first tap while you type, ${height} px visible`, async ({ page }) => {
			const { field, add } = await typeComment(page, height);
			await add.scrollIntoViewIfNeeded();
			// One tap where the button stands now, with no second try: a tap that misses is the bug.
			const box = (await add.boundingBox()) as { x: number; y: number; width: number; height: number };
			const y = (Math.max(box.y, 0) + Math.min(box.y + box.height, Math.max(height, ONE_LINE))) / 2;
			expect(y).toBeLessThan(Math.max(height, ONE_LINE));
			await page.touchscreen.tap(box.x + box.width / 2, y);
			await expectAdded(page, field);
		});
	}

	// The press takes the focus from the field. Nothing may move under the finger before it lets go: not the panel, and not the notice.
	test('with a notice up, a button next to the field takes a slow first press', async ({ page }) => {
		const { field, add } = await typeComment(page, ONE_TAB);
		await raiseNotice(page);
		const toast = page.locator('[data-sonner-toast]').first();
		await expect(toast).toHaveAttribute('data-y-position', 'top');
		await add.scrollIntoViewIfNeeded();
		const place = async () => [await add.boundingBox(), await toast.boundingBox()];
		let was = await place();
		// Settled: the panel has made its room.
		await expect.poll(async () => { const now = await place(); const same = JSON.stringify(now) === JSON.stringify(was); was = now; return same; }, { intervals: [300] }).toBe(true);
		const box = was[0] as { x: number; y: number; width: number; height: number };
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		// Two drawn frames and every task before them.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
		expect(await place()).toEqual(was);
		await page.mouse.up();
		await expectAdded(page, field);
		await expect(toast).toHaveAttribute('data-y-position', 'bottom');
	});

	test('the X of a notice that stays is pressed where the page takes a touch, 16 px visible', async ({ page }) => {
		// Full storage refuses the deck, and the Studio says so in a notice that stays.
		await page.addInitScript(() => {
			const setItem = Storage.prototype.setItem;
			Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
				if (key.startsWith('feybon-studio-src-') && !sessionStorage.getItem('room')) throw new DOMException('quota', 'QuotaExceededError');
				return setItem.call(this, key, value);
			};
		});
		await gotoStudio(page);
		await EDITS[0].open(page);
		const field = EDITS[0].field(page);
		await typeIn(page, field);
		await field.pressSequentially('Board only');
		await field.blur();
		const toast = page.locator('[data-sonner-toast]', { hasText: 'storage is full' });
		await expect(toast).toBeVisible();
		await page.evaluate(() => sessionStorage.setItem('room', '1')); // the next save works, so the notice does not come back
		await field.focus();
		await setVisible(page, TWO_TABS);
		// The notice that says what changed stands in front of one that stays. Its button puts it away.
		const other = page.locator('[data-sonner-toast]', { has: page.locator('[data-button]') });
		if (await other.count()) await other.first().locator('[data-button]').tap();
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
		const x = toast.getByRole('button', { name: 'Close toast', exact: true });
		await expect.poll(async () => { const b = await x.boundingBox(); return b && b.y >= 0 && b.y + b.height / 2 < TWO_TABS; }, 'the middle of the X is in what is visible').toBe(true);
		const b = (await x.boundingBox()) as { x: number; y: number; width: number; height: number };
		await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
		await expect(toast).toHaveCount(0);
		await expect(field).toBeFocused();
	});

	test('with a notice up, the field ends beside it and shows in full, keyboard down and up', async ({ page }) => {
		await gotoStudio(page);
		await openScope(page, 'Slide', CHROME.slideTab.notes);
		const field = page.getByRole('textbox', { name: 'Handout for this slide' });
		await expect(field).toBeVisible();
		await raiseNotice(page);
		await field.tap();
		const toast = page.locator('[data-sonner-toast]').first();
		await expect(toast).toBeVisible();
		await expectShown(field);
		const beside = () =>
			expect
				.poll(async () => {
					const [f, t] = [await field.boundingBox(), await toast.boundingBox()];
					return f && t ? f.x + f.width <= t.x || t.x + t.width <= f.x : null;
				})
				.toBe(true);
		await beside();
		// Over the keyboard the notice is narrow and at one end, above the keys (#4833), and the field is beside it there too.
		await setVisible(page, ONE_TAB);
		await expectShown(field);
		await expectLineShown(field);
		await beside();
	});

	// Settings pages with long lines of text: each stays as wide as the phone.
	for (const name of ['OpenRouter', 'Narration', 'Export', 'Advanced']) {
		test(`the Settings page ${name} is as wide as the phone, and scrolls`, async ({ page }) => {
			await gotoStudio(page);
			await openSettings(page);
			await turn(page);
			await sheetOf(page).getByRole('button', { name: new RegExp(`^${name}`) }).click();
			await expect(sheetOf(page).locator('[data-settings-title]')).toHaveText(name);
			await expectFits(page);
			if (name === 'OpenRouter') {
				const key = sheetOf(page).getByRole('textbox').first();
				await typeIn(page, key);
				await expectShown(key);
				await expectLineShown(key);
			}
		});
	}

	// Each finger starts on the title row, from a place the test sets, so no glide decides where it lands.
	for (const { name, from, by, after } of [
		{ name: 'up, the panel scrolls and stays open', from: 0, by: -78, after: 'scrolled' },
		{ name: 'down in a scrolled panel, it scrolls back and stays open', from: 30, by: 158, after: 'at the top' },
		{ name: 'down at the top, the panel closes', from: 0, by: 200, after: 'closed' },
	]) {
		test(`a finger on the title: ${name}`, async ({ page, browserName }) => {
			test.skip(browserName !== 'chromium', 'only Chromium takes real touch input here');
			await gotoStudio(page);
			await openScope(page, 'Slide', CHROME.slideTab.notes);
			const sheet = sheetOf(page);
			await expect(sheet).toHaveAttribute('data-swipe-ready', '');
			// The section menu opens when the strip is too short for every tab. It fades out over the title, and gives the focus
			// back to its button, which scrolls the panel: so the place is set once it has gone.
			await expect(page.locator('[role="menu"]')).toHaveCount(0);
			await sheet.evaluate((el, y) => {
				el.scrollTop = y;
			}, from);
			await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBe(from);
			const y0 = (await sheet.evaluate((el) => el.getBoundingClientRect().top)) + (from ? 12 : 40);
			// Over the panel's name: a notice takes room at the right and moves the buttons.
			const x = await sheet.locator('h2').first().evaluate((el) => el.getBoundingClientRect().left + 20);
			const cdp = await page.context().newCDPSession(page);
			const at = (y: number) => [{ x, y, id: 1 }];
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(y0) });
			for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(y0 + (by * i) / 8) });
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			if (after === 'closed') return void (await expect(page.locator('.lx-sheet-bottom[data-state="open"]')).toHaveCount(0));
			if (after === 'scrolled') await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(20);
			else await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBe(0);
			await expect(sheet).toHaveAttribute('data-state', 'open');
		});
	}
});
