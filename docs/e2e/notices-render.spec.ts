import { openDeckInCompose, savedDeck } from './compose-insert';
import { RENDER_NOTICES } from './storage-pin';
import { appendToEditor, CHROME, deckSwitcher, expect, gotoStudio, openInspector, openSection, persistedSource, test } from './studio-fixture';

// THE TOAST ITSELF, drawn and clicked for real, one test per kind lib/notify.ts raises (status, action, sticky).
// Every other spec logs its toasts instead of drawing them (e2e/notices.ts); this file opts back in, so the pill a
// person sees, and the button they press on it, still have a test on the real Studio.

test.use({ storageState: RENDER_NOTICES });

/** One drawn pill, live (not on its way out), by its text. */
const pill = (page: import('@playwright/test').Page, text: string | RegExp) => page.locator('[data-sonner-toast]:not([data-removed="true"])').filter({ hasText: text });

test('@smoke a status notice draws a pill with its message', async ({ page }) => {
	await gotoStudio(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expect(pill(page, 'New deck created')).toBeVisible();
	// Drawn, so not logged: the opt-in reaches the page.
	expect(await page.evaluate(() => '__latticeNotices' in window)).toBe(false);
});

test('@smoke an action notice draws its button, and a click on it runs the action', async ({ page }) => {
	await gotoStudio(page);
	await openInspector(page);
	await openSection(page, CHROME.deckTab.chrome);
	await page.getByRole('switch', { name: 'Pagination' }).click();
	await expect.poll(() => persistedSource(page)).toContain('pagination: false');
	const undo = pill(page, 'Pagination off').getByRole('button', { name: 'Undo', exact: true });
	await expect(undo).toBeVisible();
	await undo.click();
	await expect.poll(() => persistedSource(page)).not.toContain('pagination:');
	await expect(pill(page, 'Pagination off')).toHaveCount(0);
});

// design/editorial.md §Studio buttons that commit: a slide delete acts at once and its toast offers Undo, with no question first.
test('a Compose slide delete asks nothing, and the toast’s Undo brings the slide back', async ({ page }) => {
	const DECK = ['<!-- @meta{layout=content} -->\n\n# One\n\nBody one.', '<!-- @meta{layout=content} -->\n\n# Two\n\nBody two.'].join('\n\n---\n\n');
	await openDeckInCompose(page, DECK);
	await expect.poll(() => savedDeck(page)).toBe(DECK);
	await page.locator('.cs-host .cs-slide').nth(1).getByRole('button', { name: 'Delete slide' }).click();
	await expect(page.locator('.cs-host .cs-slide'), 'one tap deleted slide Two').toHaveCount(1);
	await expect.poll(() => savedDeck(page)).not.toContain('Body two.');
	const undo = pill(page, 'Deleted “Two”.').getByRole('button', { name: 'Undo', exact: true });
	await expect(undo).toBeVisible();
	await undo.click();
	await expect(page.locator('.cs-host .cs-slide'), 'Undo brought slide Two back').toHaveCount(2);
	await expect.poll(() => savedDeck(page)).toBe(DECK);
});

test('@smoke a sticky notice stays until its close button is pressed', async ({ page }) => {
	// A full localStorage refuses the deck write (deck-save-failure.spec.ts): the Studio says so in a sticky notice.
	await page.addInitScript(() => {
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
			if (key.startsWith('lattice-studio-src-')) throw new DOMException('quota', 'QuotaExceededError');
			return setItem.call(this, key, value);
		};
	});
	await page.clock.install();
	await gotoStudio(page);
	await appendToEditor(page, '\n\nAn edit that will not fit');
	const sticky = pill(page, "Couldn't save a deck: this browser's storage is full.");
	await expect(sticky).toBeVisible();
	// Past both other kinds' dwell (6 s is the longest): a sticky never expires.
	await page.clock.runFor(10_000);
	await expect(sticky).toBeVisible();
	await sticky.getByRole('button', { name: 'Close toast', exact: true }).click();
	await expect(sticky).toHaveCount(0);
});

// The action toast's lifetime, on the page clock: still up just before its 6 s (`ACTION_DURATION`, lib/notify.ts), gone
// just after. toast-clearance.spec.ts pins its toasts to measure where they stand, so this is the test of how long one stays.
test('@smoke an action notice leaves on its own after its dwell', async ({ page }) => {
	await page.clock.install();
	await gotoStudio(page);
	await openInspector(page);
	await openSection(page, CHROME.deckTab.chrome);
	// From here only runFor moves the page's time: an installed clock otherwise keeps pace with the wall clock, and an
	// expect's retries would wait the dwell out. Paused before the toast rises, so its whole dwell is on this clock.
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5_000));
	await page.getByRole('switch', { name: 'Pagination' }).click();
	const action = pill(page, 'Pagination off');
	// Raising the toast takes a timer, so the clock steps a frame at a time until it shows: its dwell began in the last step.
	for (let frame = 0; frame < 120 && !(await action.isVisible()); frame++) await page.clock.runFor(16);
	await expect(action).toBeVisible();
	await page.clock.runFor(5_500);
	await expect(action, 'still up before its dwell ends').toBeVisible();
	await page.clock.runFor(1_000);
	await expect(action, 'gone once its dwell ends').toHaveCount(0);
});

test('@smoke @webkit-phone an action notice takes a tap over an open modal sheet', async ({ page }) => {
	// A modal sets `pointer-events: none` on <body>, and the toaster lives there, so a pill's button showed and ignored
	// every tap until ui/sonner.tsx gave the toaster `pointer-events: auto`. Measured on iOS: "<file> is ready · Save"
	// over the Share sheet (download-ios.js).
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.evaluate(() => {
		const w = window as unknown as { __pressed: number };
		w.__pressed = 0;
		const detail = { message: 'deck.pdf is ready', opts: { label: 'Save', onClick: () => w.__pressed++ } };
		window.dispatchEvent(new CustomEvent('lattice:notify-action', { cancelable: true, detail }));
	});
	const save = pill(page, 'deck.pdf is ready').getByRole('button', { name: 'Save', exact: true });
	await expect(save).toBeVisible();
	const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0);
	if (hasTouch) await save.tap();
	else await save.click();
	await expect.poll(() => page.evaluate(() => (window as unknown as { __pressed: number }).__pressed)).toBe(1);
	await expect(page.getByRole('dialog')).toBeVisible();
});
