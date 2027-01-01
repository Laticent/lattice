import { appendFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { addLibraryPhoto, insertVia, openDeckInCompose } from './compose-insert';
import { confirmPhotoFormat } from './photo-format';
import { CHROME, expect, gotoStudio, openAddSlide, openChat, openLive, openSection, openSettings, openStudioMenu, test } from './studio-fixture';

// THE FIELD YOU TAP IS IN VIEW OVER THE KEYBOARD, WHEREVER IT STOOD (#4819, #4872; ui/touch-overlay-phone.ts `keepInView`).
//
// Every text field of every Studio panel, on a phone held upright and sideways. The panel is scrolled so the field stands at
// one height after another, half out at the top to half out at the bottom; each time it gets a real tap and the keyboard
// comes up. Then the line of text you type has to show whole, and so does the whole field where there is room for it. Each
// height counts: a rule that caught a field near the middle and missed it at the edge passed a test with one height (#4836).
//
// The keyboard is the visual viewport set by hand, as in sheet-phone-fit.spec.ts: a phone's window and touch, NOT an iPhone.
// `FIELD_SWEEP_OUT=<file>` writes one row per height.

const STEP = 40;
/** Safari's bar starts about 9 px below what it reports as visible, so in 16 px one line of text still fits above it. */
const ONE_LINE = 24;
const UPRIGHT = { width: 402, height: 714 };
const SIDEWAYS = { width: 874, height: 292 };
/** What an iPhone 17 Pro reports as visible over the keyboard, with one tab and with Safari's row of tabs (upright: a smaller phone). */
const HOLDS = [
	{ name: 'upright', box: UPRIGHT, visible: [330, 292] },
	{ name: 'sideways', box: SIDEWAYS, visible: [60, 16] },
];

/** The open panel: a bottom sheet, or the centered box that search and New slide turn into sideways. */
const sheetOf = (page: Page) => page.locator('[role="dialog"][data-state="open"]').last();

const OBJECTS = [
	'# Team',
	'Lead `!{Ada Okafor, c3}` and store `^{database, lg}` and `{LIVE, c2}` and `~{3 5 8 6, bar}` here.',
	'Plain line.',
	'The [notes](https://example.com/notes) say $x^2$.',
	'![Elsewhere](https://example.com/x.png)',
	'$$\n\\frac{a}{b}\n$$',
	'<div class="note">\n  <b>Keep</b> this\n</div>',
	'`@video{"https://vimeo.com/123456789", title=The film}`',
	'```js\nlet a = 1;\n```',
].join('\n\n');

/** The photo picker has a search field only over a Library with a photo in it, so one goes in first, from the picker itself. */
async function openPhotoPicker(page: Page): Promise<void> {
	await openDeckInCompose(page, OBJECTS);
	await page.locator('.cs-slide-content p').nth(1).click();
	await insertVia(page, 'Image');
	const png = await page.screenshot({ clip: { x: 0, y: 0, width: 40, height: 40 } });
	await sheetOf(page).locator('input[type="file"]').setInputFiles({ name: 'Harbor.png', mimeType: 'image/png', buffer: png });
	await confirmPhotoFormat(page);
	await page.getByRole('button', { name: 'Replace photo' }).click();
	await expect(page.getByRole('textbox', { name: 'Search photos' })).toBeVisible();
}

/** A photo's details in the Library: a centered box upright too. */
async function openPhotoDetails(page: Page): Promise<void> {
	await fromMenu(/^Library/)(page);
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await addLibraryPhoto(page, 'Harbor.png', '#1a6fb5');
	await page.locator('[data-media-card]').first().getByRole('button').first().click();
	await expect(page.locator('[data-media-detail]')).toBeVisible();
}

const FIELDS = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="number"], input[type="password"], input[type="url"], input[type="email"]';

const scope = (name: 'Deck' | 'Slide', section: string) => async (page: Page) => {
	await page.getByRole('button', { name: CHROME.deckSettingsAt.mobileButton, exact: true }).first().click();
	const button = page.getByRole('button', { name: `${name} scope` });
	if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
	return () => openSection(page, section);
};
const asList = (name: 'Deck' | 'Slide', section: string) => async (page: Page) => {
	await (await scope(name, section)(page))();
	return () => sheetOf(page).getByRole('radio', { name: 'List' }).or(sheetOf(page).getByRole('button', { name: /^List/ })).first().click();
};
const fromMenu = (name: RegExp, then?: RegExp) => async (page: Page) => {
	await openStudioMenu(page);
	await sheetOf(page).getByRole('button', { name }).click();
	if (then) return () => sheetOf(page).getByRole('button', { name: then }).first().click();
};

/** Opens a panel upright; what it returns runs after the turn, which draws a panel anew at its first part. */
type Open = (page: Page) => Promise<unknown>;
// Not here: the address of a link and the language of a code block. They are bubbles beside the text, which no rule of ours holds, and
// the builders, deck rename and the find bar, which are the page itself: the browser scrolls those to the caret.
const PANELS: [name: string, open: Open][] = [
	['Deck settings, Chrome', scope('Deck', CHROME.deckTab.chrome)],
	['Deck settings, General', scope('Deck', CHROME.deckTab.general)],
	['Deck settings as one list', asList('Deck', CHROME.deckTab.chrome)],
	['Slide settings, Asides', scope('Slide', CHROME.slideTab.notes)],
	['Slide settings, Comments', scope('Slide', CHROME.slideTab.comments)],
	['Slide settings as one list', asList('Slide', CHROME.slideTab.notes)],
	['Chat', openChat],
	['Live', openLive],
	['the Library', fromMenu(/^Library/)],
	['search', fromMenu(/^Search/)],
	['New slide', openAddSlide],
	['Feedback', fromMenu(/^Send feedback/)],
	['Settings', openSettings],
	...['OpenRouter', 'Spend and limits', 'How AI writes'].map((name): [string, Open] => [
		`Settings, ${name}`,
		async (page) => {
			await openSettings(page);
			return () => sheetOf(page).getByRole('button', { name: new RegExp(`^${name}`) }).click();
		},
	]),
	...(['avatar Ada Okafor', 'icon database', 'image: Elsewhere', 'pill LIVE', 'spark, bar', 'math: x^2', 'math block', 'HTML block', 'video, The film'] as const).map((name): [string, Open] => [
		`the editor of ${name}`,
		async (page) => { await openDeckInCompose(page, OBJECTS); await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click(); },
	]),
	['the photo picker', openPhotoPicker],
	['the details of a photo', openPhotoDetails],
	['the icon grid', async (page) => { await openDeckInCompose(page, OBJECTS); await page.getByRole('button', { name: 'Edit icon database' }).click(); await sheetOf(page).getByRole('button', { name: 'Change icon' }).click(); }],
];

/** The panel stands still: it opens, and a centered box glides back when the keyboard goes. */
const settled = (page: Page): Promise<unknown> => sheetOf(page).evaluate(async (el) => { await new Promise(requestAnimationFrame); await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined))); });

const setVisible = (page: Page, height: number | null): Promise<void> =>
	page.evaluate((h) => {
		const vv = window.visualViewport as VisualViewport;
		Object.defineProperty(vv, 'height', { configurable: true, get: () => h ?? window.innerHeight });
		vv.dispatchEvent(new Event('resize'));
	}, height);

/** Scrolls the field's box so the field's top is `at` px below where the box can first show half of it. Returns the point to tap,
 *  the top it got, and how far down it can go; no point when nothing of the field can be tapped there. */
const place = (field: Locator, at: number) =>
	field.evaluate((el, at) => {
		let box = el.parentElement;
		while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.matches('[role="dialog"]') ? null : box.parentElement;
		const half = el.getBoundingClientRect().height / 2;
		const edge = box?.getBoundingClientRect();
		if (box && edge) box.scrollTop += el.getBoundingClientRect().top - (Math.max(0, edge.top) - half + at);
		const f = el.getBoundingClientRect();
		const top = Math.max(f.top, edge?.top ?? 0, 0);
		const end = Math.min(f.bottom, edge?.bottom ?? window.innerHeight, window.innerHeight);
		const x = f.left + f.width / 2;
		const y = (top + end) / 2;
		const reach = edge ? Math.min(edge.bottom, window.innerHeight) - Math.max(0, edge.top) : 0;
		return { x, y, top: Math.round(f.top), reach, hit: end - top > 4 && el.contains(document.elementFromPoint(x, y)) };
	}, at);

/** Rows you cannot see of the line of text being typed, and of the whole field: under the keyboard, off the screen or covered. */
const hidden = (field: Locator) =>
	field.evaluate((el, floor) => {
		const f = el.getBoundingClientRect();
		const style = getComputedStyle(el);
		const end = Math.max(floor, window.visualViewport?.height ?? window.innerHeight);
		const covered = (from: number, to: number) => {
			let rows = 0;
			for (let y = Math.ceil(from) + 1; y < Math.floor(to) - 1; y++) if (y < 0 || y >= end || !el.contains(document.elementFromPoint(f.left + f.width / 2, y))) rows++;
			return rows;
		};
		const text = Math.min(18, f.height);
		const first = f.top + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop) + (Number.parseFloat(style.lineHeight) - text) / 2;
		const lineTop = el instanceof HTMLTextAreaElement ? first : (f.top + f.bottom - text) / 2;
		return { line: covered(lineTop, lineTop + text), field: covered(f.top, f.bottom), height: Math.round(f.height), focused: document.activeElement === el };
	}, ONE_LINE);

test.describe('a tapped field in a phone panel @mobile @webkit-phone @gecko', () => {
	// Firefox has no phone emulation: a phone's window and touch are what it takes (`isMobile` throws there).
	test.use({ hasTouch: true, isMobile: async ({ browserName }, use) => use(browserName !== 'firefox'), viewport: UPRIGHT });

	for (const hold of HOLDS) {
		for (const [name, open] of PANELS) {
			test(`${hold.name}, ${name}: every field shows over the keyboard from every height`, async ({ page, browserName }) => {
				test.slow();
				await gotoStudio(page);
				const then = await open(page);
				if (hold.box !== UPRIGHT) await page.setViewportSize(hold.box);
				if (typeof then === 'function') await then();
				const fields = sheetOf(page).locator(FIELDS);
				await expect(fields.first()).toBeVisible();
				// The menu a section was picked from fades out over the panel.
				await expect(page.locator('[role="menu"]')).toHaveCount(0);
				await settled(page);
				const misses: string[] = [];
				let tried = 0;
				for (let i = 0; i < (await fields.count()); i++) {
					const field = fields.nth(i);
					if (!(await field.isVisible()) || !(await field.isEnabled())) continue;
					const label = await field.evaluate((el) => el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? el.id);
					for (const visible of hold.visible) {
						const seen = new Set<number>();
						// The long lists hold the same fields as the sections, which take the small steps.
						for (let at = 0, reach = 1; at <= reach; at += name.endsWith('as one list') ? STEP * 4 : STEP) {
							await field.evaluate((el) => (el as HTMLElement).blur());
							await setVisible(page, null);
							await settled(page);
							const spot = await place(field, at);
							reach = spot.reach;
							if (!spot.hit || seen.has(spot.top)) continue;
							seen.add(spot.top);
							await page.touchscreen.tap(spot.x, spot.y);
							await expect(field).toBeFocused();
							await setVisible(page, visible);
							const good = (r: { line: number; field: number }) => r.line === 0 && (visible === 16 || r.field === 0);
							let r = await hidden(field);
							await expect.poll(async () => good((r = await hidden(field))), { timeout: 2000, intervals: [30, 60, 120] }).toBe(true).catch(() => undefined);
							tried++;
							const row = `${label}, ${visible} px visible, tapped at ${spot.top}: ${r.line} rows of the line hidden, ${r.field} of ${r.height} of the field`;
							if (!good(r)) misses.push(row);
							if (process.env.FIELD_SWEEP_OUT) appendFileSync(process.env.FIELD_SWEEP_OUT, `${[browserName, hold.name, name, label, visible, spot.top, r.line, r.field, r.height, good(r) ? 'ok' : 'MISS'].join('\t')}\n`);
						}
						expect(seen.size, `heights tried for ${label}`).toBeGreaterThan(0);
					}
				}
				expect(tried, 'fields tried').toBeGreaterThan(0);
				expect(misses, `misses of ${tried} heights tried`).toEqual([]);
			});
		}
	}
});
