// WORDS TYPED IN A STUDIO FIELD OUTLIVE THE PAGE (#4929). A speaker note used to be saved only when its author left the box, so
// a reload or a closed tab lost it, with no warning. Each test types and then does NOT leave the field.
import type { Page } from '@playwright/test';
import { composeDeck } from './compose-insert';
import { storagePin } from './storage-pin';
import { CHROME, deckSwitcher, expect, gotoStudio, noNotice, noticeTexts, openDeckSettingsAt, openInspectorTab, openSection, openSlideSettings, pressNotice, studioUndo, test, waitForStudioPaint } from './studio-fixture';

const DECK = '# One\n\nFirst.\n\n---\n\n# Two\n\nSecond.\n';
const text = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('feybon-studio-src-welcome') ?? '""') as string);

async function open(page: Page): Promise<void> {
	await page.goto('/404');
	await page.evaluate((d) => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(d)), DECK);
	await gotoStudio(page);
}
async function field(page: Page, name: RegExp, tab: string = CHROME.slideTab.notes) {
	await openSlideSettings(page);
	await openSection(page, tab);
	const box = page.getByRole('textbox', { name }).filter({ visible: true }).first();
	await box.click();
	await expect(box).toBeFocused();
	return box;
}
/** Type in the field that has the focus, and wait until the words show in it: the tab can be closed from here before Firefox has
 *  given the page a single letter, which nobody at a keyboard can do. */
async function type(page: Page, words: string): Promise<void> {
	await page.keyboard.type(words);
	await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value ?? '')).toContain(words);
}
const AWAY = "Words not on your slide yet are waiting in Slide settings.";
const NOTE = /^Speaker notes for this slide$/;
const NOTES = [
	[NOTE, '@note{'],
	[/^Say .* for this slide$/, '@say{'],
	[/^Alt text.* for this slide$|^Accessible description.* for this slide$/, '@alt{'],
	[/^Handout.* for this slide$/, '@handout{'],
] as const;

for (const tag of ['@gecko', '@webkit-phone']) {
	test.describe(`typed and not left ${tag}`, () => {
		test('each of the four notes is in the deck after a reload', async ({ page }) => {
			await open(page);
			for (const [name, mark] of NOTES) {
				await field(page, name);
				await type(page, 'Thank the team');
				await page.reload();
				await waitForStudioPaint(page);
				expect(await text(page), `${name}`).toContain(`${mark}Thank the team}`);
			}
		});

		test('a note is in the deck after the tab is closed', async ({ page, context }) => {
			await open(page);
			await field(page, NOTE);
			await type(page, 'Thank the team');
			// With `runBeforeUnload` the page really goes through closing, and `close` returns before it is over.
			await Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })]);
			const next = await context.newPage();
			await gotoStudio(next);
			expect(await text(next)).toContain('@note{Thank the team}');
		});

		test('a note is saved at a pause, and the typing goes on where it was', async ({ page }) => {
			await open(page);
			const box = await field(page, NOTE);
			await type(page, 'Thank team ');
			await expect.poll(() => text(page)).toContain('@note{Thank team}');
			// The space at the end is still there for the next word, and the caret stays in the middle of a sentence.
			await type(page, 'now');
			await expect(box).toHaveValue('Thank team now');
			for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
			await type(page, 'the ');
			await expect.poll(() => text(page)).toContain('@note{Thank the team now}');
			await type(page, 'whole ');
			await expect(box).toHaveValue('Thank the whole team now');
			await expect(box).toBeFocused();
		});

		test('a comment that was not added waits for its author', async ({ page }) => {
			await open(page);
			await field(page, /^New comment for this slide$/, 'Comments');
			await type(page, 'Check this figure');
			await page.reload();
			await waitForStudioPaint(page);
			await openSlideSettings(page);
			await openSection(page, 'Comments');
			await expect(page.getByRole('textbox', { name: 'New comment, not saved' })).toHaveValue('Check this figure');
		});
	});
}

for (const tag of ['@gecko', '@webkit-phone']) {
	test(`a note typed in the slide itself is in the deck after a reload ${tag}`, async ({ page }) => {
		await open(page);
		const compose = page.getByRole('button', { name: 'Compose — rich editor' }).or(page.getByRole('radio', { name: 'Compose — rich editor' })).filter({ visible: true });
		if (await compose.count()) await compose.first().click();
		await page.getByRole('button', { name: /^Add a say note/ }).filter({ visible: true }).first().click();
		const box = page.locator('.cs-comment-field').filter({ visible: true }).first();
		await box.click();
		await expect(box).toBeFocused();
		await type(page, 'Thank the team');
		await page.reload();
		await waitForStudioPaint(page);
		expect(await text(page)).toContain('@say{Thank the team}');
	});

	test(`the chat's menu still opens after the app was left and came back ${tag}`, async ({ page }) => {
		await open(page);
		await page.getByRole('button', { name: 'Toggle Chat' }).filter({ visible: true }).first().click();
		const box = page.locator('textarea[aria-label*="Mastro"], textarea[placeholder*="Ask"]').filter({ visible: true }).first();
		await box.click();
		await expect(box).toBeFocused();
		// What a phone does: the page is hidden and shown again, and the field is never blurred.
		await page.evaluate(() => {
			for (const state of ['hidden', 'visible']) {
				Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
				document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
			}
		});
		await page.keyboard.type('/');
		await expect(page.getByRole('listbox').filter({ visible: true }).first()).toBeVisible();
	});
}

test('half a composed word is not saved at a pause, and the whole word is', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'only Chromium can be asked to compose');
	await open(page);
	const box = await field(page, NOTE);
	await page.clock.install();
	const ime = await page.context().newCDPSession(page);
	await ime.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
	await expect(box).toHaveValue('にほ');
	// Three seconds of timers, in steps: the pause writes the deck, the page draws it, and only then does the deck's own save start.
	for (let i = 0; i < 6; i++) await page.clock.runFor(500);
	expect(await text(page)).not.toContain('@note');
	await ime.send('Input.insertText', { text: '日本' });
	await expect.poll(() => text(page)).toContain('@note{日本}');
	await expect(box).toHaveValue('日本');
});

test('a space typed in the footer before the app is left is there for the next word', async ({ page }) => {
	await open(page);
	await openInspectorTab(page, 'chrome');
	const box = page.getByRole('textbox', { name: /^Footer/ }).first();
	await box.click();
	await expect(box).toBeFocused();
	await type(page, 'Board ');
	await page.evaluate(() => {
		for (const state of ['hidden', 'visible']) {
			Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
			document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
		}
	});
	await expect.poll(() => text(page)).toContain('footer: Board');
	await type(page, 'pack');
	await expect(box).toHaveValue('Board pack');
});

test('coming back to a comment that was not added says where it waits, and Show goes to its box @gecko @webkit-phone @crosswidth', async ({ page }) => {
	// On a phone the panel is a sheet, and is not open on the way back: nothing but the notice says where the comment is.
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page);
	await field(page, /^New comment for this slide$/, 'Comments');
	await type(page, 'Check this figure');
	await page.reload();
	await waitForStudioPaint(page);
	await pressNotice(page, AWAY, 'Show');
	const box = page.getByRole('textbox', { name: 'New comment, not saved' });
	await expect(box).toHaveValue('Check this figure');
	await expect(box).toBeFocused();
	await page.getByRole('button', { name: 'Discard' }).click();
	await expect(box).toHaveCount(0);
	// Thrown away: the next visit says nothing.
	await page.reload();
	await waitForStudioPaint(page);
	expect(await noNotice(page, AWAY)).toBe(true);
});

test('another tab does not offer a comment that is still being typed in this one @gecko', async ({ page, context }) => {
	await open(page);
	await field(page, /^New comment for this slide$/, 'Comments');
	await type(page, 'Check this figure');
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
		document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
	});
	const kept = () => page.evaluate(() => localStorage.getItem('feybon-studio-words-welcome') ?? '');
	await expect.poll(kept).toContain('Check this figure');
	const other = await context.newPage();
	await gotoStudio(other);
	await openSlideSettings(other);
	await openSection(other, 'Comments');
	await expect(other.getByRole('textbox', { name: /^New comment for this slide$/ })).toBeVisible();
	const offered = other.getByRole('textbox', { name: 'New comment, not saved' });
	await expect(offered).toHaveCount(0);
	// The tab is gone for good: now they are offered.
	await page.close({ runBeforeUnload: true });
	await expect(offered).toHaveValue('Check this figure');
});

test('one Undo takes back a stretch of typing, with one notice @gecko', async ({ page }) => {
	await open(page);
	await field(page, NOTE);
	await type(page, 'First words.');
	await expect.poll(() => text(page)).toContain('@note{First words.}');
	await type(page, ' Then more.');
	await expect.poll(() => text(page)).toContain('@note{First words. Then more.}');
	expect((await noticeTexts(page)).filter((t) => t.includes('This slide')), 'nothing is said while typing').toEqual([]);
	await studioUndo(page).click();
	await expect.poll(() => text(page)).not.toContain('@note');
	await expect(page.getByRole('textbox', { name: NOTE })).toHaveValue('');
});

test('a page that is hidden and never comes back has the note @gecko', async ({ page }) => {
	await open(page);
	await field(page, NOTE);
	await type(page, 'Thank the team');
	// Read in the same task: a phone may run nothing after this event.
	const saved = await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
		document.dispatchEvent(new Event('visibilitychange'));
		return localStorage.getItem('feybon-studio-src-welcome');
	});
	expect(saved).toContain('@note{Thank the team}');
});

test('a comment stays in its box while the page is hidden and comes back @gecko', async ({ page }) => {
	await open(page);
	const box = await field(page, /^New comment for this slide$/, 'Comments');
	await type(page, 'Check this');
	const see = (state: string) =>
		page.evaluate((s) => {
			Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
			document.dispatchEvent(new Event('visibilitychange'));
			return Object.keys(localStorage).some((k) => localStorage.getItem(k)?.includes('Check this'));
		}, state);
	expect(await see('hidden')).toBe(true);
	// Still kept: a phone can end the page next time without a word to it.
	expect(await see('visible')).toBe(true);
	await expect(box).toHaveValue('Check this');
	await expect(page.getByRole('textbox', { name: 'New comment, not saved' })).toHaveCount(0);
});

/** A new comment that was typed and not added, once the pause has kept it. */
async function pausedComment(page: Page) {
	await open(page);
	const box = await field(page, /^New comment for this slide$/, 'Comments');
	await type(page, 'Check this');
	const kept = () => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('feybon-studio-words-') && localStorage.getItem(k)?.includes('Check this')));
	await expect.poll(kept).toBe(true);
	return { box, kept };
}

test('a comment is kept at a pause, with the page in front, until it is added @gecko @webkit-phone @crosswidth', async ({ page }) => {
	const { box, kept } = await pausedComment(page);
	await expect(box).toBeFocused();
	await expect(page.getByRole('textbox', { name: 'New comment, not saved' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Add comment' }).filter({ visible: true }).first().click();
	await expect(box).toHaveValue('');
	await expect.poll(kept).toBe(false);
});

test('a comment its author deleted does not come back after a reload @gecko @webkit-phone @crosswidth', async ({ page }) => {
	const { box, kept } = await pausedComment(page);
	for (let i = 0; i < 'Check this'.length; i++) await page.keyboard.press('Backspace');
	await expect(box).toHaveValue('');
	await page.reload();
	await waitForStudioPaint(page);
	expect(await kept()).toBe(false);
	await openSlideSettings(page);
	await openSection(page, 'Comments');
	await expect(page.getByRole('textbox', { name: /^New comment/ }).filter({ visible: true })).toHaveCount(1);
	expect(await noNotice(page, AWAY)).toBe(true);
});

// The other fields that save on leaving. They are told the same way (save-fields.ts). Each is typed in and not left.
const reloaded = async (page: Page) => {
	await page.reload();
	await waitForStudioPaint(page);
};

/** A section of the deck's settings, by the door this screen has. A phone's door opens on the slide, so Deck is pressed next. */
async function deckSection(page: Page, tab: 'chrome' | 'speech') {
	const width = page.viewportSize()?.width ?? 1440;
	if (width < 1200) await openDeckSettingsAt(page, width);
	await openInspectorTab(page, tab);
}

test('a footer is kept @gecko @webkit-phone @crosswidth', async ({ page }) => {
	await open(page);
	await deckSection(page, 'chrome');
	const box = page.getByRole('textbox', { name: /^Footer/ }).first();
	await box.click();
	await expect(box).toBeFocused();
	await type(page, 'Board pack');
	await reloaded(page);
	expect(await text(page)).toMatch(/^footer: "?Board pack/m);
});

test('the name of a deck is kept @gecko @webkit-phone @crosswidth', async ({ page }) => {
	await open(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: /^Rename/ }).click();
	const box = page.locator('[data-deck-rename]');
	await expect(box).toBeFocused();
	await type(page, 'Board pack');
	await reloaded(page);
	expect(await text(page)).toContain('Board pack');
});

test('a term is kept @gecko @webkit-phone @crosswidth', async ({ page }) => {
	await open(page);
	await deckSection(page, 'speech');
	await page.getByRole('button', { name: /^Add (a )?term/ }).click();
	await page.getByLabel('Term', { exact: true }).fill('EBITDA');
	await page.getByLabel('Say it as').click();
	await type(page, 'ee bit dah');
	await reloaded(page);
	expect(await text(page)).toContain('ee bit dah');
});

test('a formula in its panel is kept @gecko @webkit-phone @crosswidth', async ({ page }) => {
	await open(page);
	await composeDeck(page, '# One\n\nThe area is $A = 1$ here.\n');
	await expect.poll(() => text(page)).toContain('$A = 1$');
	await page.getByRole('button', { name: 'Edit math: A = 1' }).click();
	const tex = page.getByRole('textbox', { name: 'TeX' });
	await tex.click();
	await page.keyboard.press('End');
	await type(page, '2');
	await reloaded(page);
	expect(await text(page)).toContain('$A = 12$');
});

test('a footer is kept when its panel closes around the caret @gecko', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page);
	await openDeckSettingsAt(page, 390);
	await openSection(page, CHROME.deckTab.chrome);
	const box = page.getByRole('textbox', { name: /^Footer/ }).first();
	await box.click();
	await expect(box).toBeFocused();
	await type(page, 'Board pack');
	await page.keyboard.press('Escape');
	await expect(box).toHaveCount(0);
	await expect.poll(() => text(page)).toMatch(/^footer: "?Board pack/m);
});

// The vault, as it ships: a reload can cut its write short, so the next page has to find the words too.
test.describe('with the deck in the vault, as shipped', () => {
	test.use({ storageState: storagePin({ deck: false }) });
	test('a note is there after a reload @gecko', async ({ page }) => {
		await gotoStudio(page);
		await field(page, NOTE);
		await type(page, 'Thank the team');
		await page.reload();
		await waitForStudioPaint(page);
		await openSlideSettings(page);
		await openSection(page, CHROME.slideTab.notes);
		await expect(page.getByRole('textbox', { name: NOTE }).filter({ visible: true }).first()).toHaveValue('Thank the team');
	});
});
