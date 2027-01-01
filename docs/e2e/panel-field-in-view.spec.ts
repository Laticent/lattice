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
const sheetOf = (page: Page) => page.locator('[role$="dialog"][data-state="open"]').last();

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
/** The Models page of Settings. Its pickers need a connected account, so OpenRouter is a stand-in with one model of each kind. */
const models = (then: (page: Page) => Promise<unknown>): Open => async (page) => {
	const model = (id: string, name: string) => ({ id, name, context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 }, supported_voices: ['Ada', 'Bo'] });
	await page.addInitScript(() => { localStorage.setItem('feybon-db-or-key', 'sk-e2e-mock-not-a-real-key'); localStorage.setItem('feybon-db-or-model', 'test/model'); });
	await page.route('https://openrouter.ai/**', (route) => route.fulfill({ json: { data: route.request().url().includes('speech') ? [model('hexgrad/kokoro-82m', 'Test Voice')] : route.request().url().includes('/models') ? [model('test/model', 'Test Model')] : [] } }));
	await gotoStudio(page);
	await openSettings(page);
	return async () => { await sheetOf(page).getByRole('button', { name: /^Models/ }).first().click(); await then(page); };
};
// Not here: the address of a link and the language of a code block. They are bubbles beside the text, which no rule of ours holds, and
// the builders, deck rename and the find bar, which are the page itself: the browser scrolls those to the caret.
const PANELS: [name: string, open: Open][] = [
	['Deck settings, Chrome', scope('Deck', CHROME.deckTab.chrome)],
	['Deck settings, General', scope('Deck', CHROME.deckTab.general)],
	['Deck settings as one list', asList('Deck', CHROME.deckTab.chrome)],
	['Slide settings, Asides', scope('Slide', CHROME.slideTab.notes)],
	['Slide settings, Comments', scope('Slide', CHROME.slideTab.comments)],
	['Slide settings as one list', asList('Slide', CHROME.slideTab.notes)],
	['Deck settings, a new term', async (page) => { const then = await scope('Deck', CHROME.deckTab.speech)(page); return async () => { await then(); await sheetOf(page).getByRole('button', { name: 'Add term' }).click(); }; }],
	['the search in Deck settings', async (page) => { await scope('Deck', CHROME.deckTab.general)(page); return () => sheetOf(page).getByRole('button', { name: 'Search deck settings' }).click(); }],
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
	['Settings, the chat model', models(async (page) => {
		await sheetOf(page).getByRole('button', { name: 'Change' }).first().click();
		await sheetOf(page).getByRole('button', { name: /^(Test Model|Claude )/ }).click();
	})],
	['Settings, the voice', models(async (page) => {
		await sheetOf(page).getByRole('button', { name: 'Change' }).nth(2).click();
		await sheetOf(page).getByRole('button', { name: 'Cloud TTS model' }).click();
		await sheetOf(page).getByRole('combobox', { name: 'Cloud TTS voice' }).click();
		await expect(sheetOf(page).getByRole('searchbox')).toHaveCount(2);
	})],
	['Settings, a key of another provider', async (page) => {
		await openSettings(page);
		return async () => { for (const name of [/^Other providers/, /^Gemini/, /^Add a Gemini key/]) await sheetOf(page).getByRole('button', { name }).first().click(); };
	}],
	['Settings, "delete" to confirm', async (page) => {
		await openSettings(page);
		return async () => {
			await sheetOf(page).getByRole('button', { name: /^Storage and backup/ }).click();
			await sheetOf(page).getByRole('button', { name: /^Delete everything/ }).click();
			await expect(page.getByRole('alertdialog')).toBeVisible();
		};
	}],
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
		while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.matches('[role$="dialog"]') ? null : box.parentElement;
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
		if (!Number.isFinite(Number.parseFloat(style.lineHeight))) throw new Error(`no line height in px: ${style.lineHeight}`);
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

	// A text longer than the field: the line the finger touched shows before the first letter, not only the field around it (#4836).
	for (const hold of HOLDS) {
		for (const [name, section, label] of [
			['the speaker note', CHROME.slideTab.notes, 'Speaker notes for this slide'],
			['a comment', CHROME.slideTab.comments, 'New comment for this slide'],
		]) {
			test(`${hold.name}, ${name}, 14 lines long: the line you tap shows`, async ({ page }) => {
				test.slow();
				await gotoStudio(page);
				const then = await scope('Slide', section)(page);
				if (hold.box !== UPRIGHT) await page.setViewportSize(hold.box);
				await then();
				const field = sheetOf(page).getByRole('textbox', { name: label });
				// Two lines that wrap, then twelve short ones: a number per line says which line the caret is on.
				await field.fill([...'ab'].map((c) => `${c} `.repeat(90).trim()).concat(Array.from({ length: 12 }, (_, i) => `line ${i + 1}`)).join('\n'));
				const misses: string[] = [];
				let low = 0;
				for (const visible of hold.visible) {
					for (const inside of [0, 0.5, 1]) {
						for (const part of [0.1, 0.5, 0.95]) {
							await field.evaluate((el) => (el as HTMLElement).blur());
							await setVisible(page, null);
							await settled(page);
							await place(field, STEP * 2);
							const at = await field.evaluate((el, [inside, part]) => {
								el.scrollTop = (el.scrollHeight - el.clientHeight) * inside;
								const f = el.getBoundingClientRect();
								const top = Math.max(f.top, 0) + 4;
								return { x: f.left + 30, y: top + (Math.min(f.bottom, window.innerHeight) - 4 - top) * part };
							}, [inside, part]);
							if (!(await field.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), at))) continue;
							await page.touchscreen.tap(at.x, at.y);
							await expect(field).toBeFocused();
							await setVisible(page, visible);
							// Counted from the end of the text, where every line is short: its lines are known without measuring a copy.
							const read = () => field.evaluate((el, floor) => {
								const area = el as HTMLTextAreaElement;
								const style = getComputedStyle(area);
								const lineHeight = Number.parseFloat(style.lineHeight);
								const after = area.value.slice(area.selectionEnd).split('\n').length - 1;
								const bottom = area.getBoundingClientRect().top + area.clientTop + area.scrollHeight - area.scrollTop - Number.parseFloat(style.paddingBottom) - after * lineHeight;
								const end = Math.max(floor, window.visualViewport?.height ?? 0);
								const x = area.getBoundingClientRect().left + 30;
								let rows = 0;
								const text = Math.min(18, lineHeight);
								const from = bottom - lineHeight + (lineHeight - text) / 2;
								for (let y = Math.ceil(from) + 1; y < Math.floor(from + text) - 1; y++) if (y < 0 || y >= end || !area.contains(document.elementFromPoint(x, y))) rows++;
								return { rows, after, short: after < 12, scroll: area.scrollTop, cut: Math.max(0, lineHeight - bottom, bottom - end) };
							}, ONE_LINE);
							let r = await read();
							if (r.short) await expect.poll(async () => (r = await read()).rows, { timeout: 2000, intervals: [30, 60, 120] }).toBe(0).catch(() => undefined);
							if (r.short && r.rows) misses.push(`${visible} px visible, line ${12 - r.after}: ${r.rows} rows hidden`);
							if (r.short) low++;
							// Then a letter. Safari scrolls the text as it is typed, and by more on an iPhone than here, so the whole line has to fit,
							// its room above and below the letters included.
							await settled(page);
							const before = (await read()).scroll;
							await page.keyboard.type('c');
							const typed = await read();
							await page.keyboard.press('Backspace');
							const where = `${visible} px visible, the text at ${inside}, tapped at ${part}`;
							if (typed.short && typed.cut > 0.5) misses.push(`${where}: ${typed.cut.toFixed(1)} px of the line cut after a letter`);
							// A text area does not say where a line that wraps is; a letter that hardly moves it means the browser found it in view.
							if (Math.abs(typed.scroll - before) > 3) misses.push(`${where}: the first letter moved the text ${typed.scroll - before} px`);
						}
					}
				}
				expect(low, 'short lines tried').toBeGreaterThan(4);
				expect(misses).toEqual([]);
			});
		}
	}

	test('after a finger has scrolled the panel, a small change of the visible height leaves it there', async ({ page }) => {
		await gotoStudio(page);
		await (await scope('Slide', CHROME.slideTab.notes)(page))();
		const field = sheetOf(page).getByRole('textbox', { name: 'Speaker notes for this slide' });
		await field.tap();
		await setVisible(page, 330);
		await expect.poll(async () => (await hidden(field)).field).toBe(0);
		await settled(page);
		const box = await field.evaluateHandle((el) => {
			let box = el.parentElement as HTMLElement;
			while (!(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement as HTMLElement;
			return box;
		});
		const scrollTop = () => box.evaluate((el) => el.scrollTop);
		// The move of a finger, as the page hears it: real touch input scrolls only in Chromium here.
		await box.evaluate((el) => { el.dispatchEvent(new Event('touchmove', { bubbles: true })); el.scrollTop += 150; });
		const left = await scrollTop();
		const frames = () => page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); });
		await setVisible(page, 322);
		await frames();
		// The field is as tall as the room, so it loses those 8 px too, and the panel's end with it.
		expect(Math.abs((await scrollTop()) - left)).toBeLessThanOrEqual(8);
		// A letter, and the next change finds the field again.
		await page.keyboard.type('a');
		await setVisible(page, 300);
		await expect.poll(async () => (await hidden(field)).field).toBe(0);
	});

	// On a tablet a photo's picture is pinned over its details. Where the keyboard leaves it no room, it covered the field.
	for (const [name, width, height] of [['upright', 820, 1180], ['sideways', 1180, 820]] as const) {
		test(`a tablet ${name}: a photo's details show the field over the keyboard, and the picture stays where there is room`, async ({ page }) => {
			await page.setViewportSize({ width, height });
			await gotoStudio(page);
			if (name === 'sideways') await page.getByRole('button', { name: 'Open Library' }).click();
			else {
				await page.getByRole('button', { name: CHROME.deckSettingsAt.tabletMenu }).first().click();
				await page.getByRole('menuitem', { name: /^Library/ }).click();
			}
			await page.getByRole('tab', { name: 'Media', exact: true }).click();
			await addLibraryPhoto(page, 'Harbor.png', '#1a6fb5');
			await page.locator('[data-media-card]').first().getByRole('button').first().click();
			const field = page.locator('[data-media-detail] textarea').first();
			const picture = page.locator('[data-media-detail-picture]');
			await expect(picture).toHaveCSS('top', '0px');
			for (const visible of [330, 400, 479, 480, 560, 639, 641]) {
				await field.evaluate((el) => (el as HTMLElement).blur());
				await setVisible(page, null);
				await settled(page);
				await field.tap();
				await setVisible(page, visible);
				await expect.poll(async () => (await hidden(field)).field, `rows of the field hidden, ${visible} px visible`).toBe(0);
			}
			await expect(picture).toHaveCSS('top', '0px');
		});
	}
});

// An iPhone's home bar takes 20px along the bottom edge of a phone held sideways. No browser here has one by itself, so Chromium is
// given one. The sheet pads itself by it and a sticky box counts that padding, so a dock with a `bottom` of its own stood 40px up, and
// the panel showed under it. Live's dock: live-panel.spec.ts. Search and New slide are centered boxes here, with no dock.
test.describe('a field docked at the bottom edge of a phone held sideways @mobile', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: UPRIGHT });
	for (const name of ['the Library', 'the photo picker', 'the icon grid']) {
		test(`${name}: it stands on the home bar`, async ({ page }) => {
			const open = PANELS.find(([n]) => n === name)?.[1] as Open;
			await gotoStudio(page);
			const then = await open(page);
			await page.setViewportSize(SIDEWAYS);
			if (typeof then === 'function') await then();
			const cdp = await page.context().newCDPSession(page);
			for (const side of ['left', 'right']) {
				await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 20, [side]: 62 } });
				const dock = sheetOf(page).locator('.panel-dock');
				await expect(dock).toHaveCSS('position', 'sticky');
				await expect(sheetOf(page), 'the sheet leaves room for the home bar').toHaveCSS('padding-bottom', '20px');
				await expect.poll(() => dock.evaluate((el) => window.innerHeight - el.getBoundingClientRect().bottom), `camera on the ${side}`).toBe(20);
			}
		});
	}
});
