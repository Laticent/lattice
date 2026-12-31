import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { openDeckInCompose, savedDeck } from './compose-insert';
import { pauseFrames, stepFramesUntil } from './frame-clock';
import { RENDER_NOTICES } from './storage-pin';
import { appendToEditor, CHROME, deckSwitcher, expect, gotoStudio, openInspector, openSection, persistedSource, test } from './studio-fixture';
import { openVaultStudio, saved } from './vault-profile';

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
	expect(await page.evaluate(() => '__feybonNotices' in window)).toBe(false);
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
			if (key.startsWith('feybon-studio-src-')) throw new DOMException('quota', 'QuotaExceededError');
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

/** No room in localStorage or this tab's own storage. `__hold`: the deck store does not answer. */
const noRoom = (page: Page) =>
	page.addInitScript(() => {
		const w = window as unknown as { __hold?: Promise<void> | null; __full?: boolean };
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
			if (w.__full && /^feybon-studio-(src|typed|early)-/.test(key)) throw new DOMException('quota', 'QuotaExceededError');
			return setItem.call(this, key, value);
		};
		const request = LockManager.prototype.request as (this: LockManager, ...a: unknown[]) => Promise<unknown>;
		LockManager.prototype.request = async function (this: LockManager, ...a: unknown[]) {
			if (String(a[0]).startsWith('feybon-deck-doc:')) await w.__hold;
			return request.apply(this, a);
		} as typeof LockManager.prototype.request;
	});
const FULL = "Couldn't save a deck: this browser's storage is full.";

test('@smoke with storage full and a deck store that does not answer, the notice comes, and downloads the deck on screen', async ({ page }) => {
	await noRoom(page);
	await openVaultStudio(page);
	await appendToEditor(page, '\n\nSaved before');
	await saved(page);
	await page.evaluate(() => {
		const w = window as unknown as { __hold?: Promise<void>; __full?: boolean; __letGo?: () => void };
		w.__full = true;
		w.__hold = new Promise((go) => { w.__letGo = go; });
	});
	await appendToEditor(page, '\n\nAn edit that has no room');
	const sticky = pill(page, FULL);
	await expect(sticky).toBeVisible();
	await appendToEditor(page, '\n\nTyped after the notice');
	const [file] = await Promise.all([page.waitForEvent('download'), sticky.getByRole('button', { name: 'Download deck', exact: true }).click()]);
	const text = await readFile(await file.path(), 'utf8');
	expect(text).toContain('An edit that has no room');
	expect(text).toContain('Typed after the notice');
	await page.evaluate(() => (window as unknown as { __letGo: () => void }).__letGo());
	await saved(page);
});

test('@smoke with localStorage full, a deck the store takes brings no notice', async ({ page }) => {
	await page.clock.install();
	await noRoom(page);
	await openVaultStudio(page);
	await appendToEditor(page, '\n\nSaved before');
	await saved(page);
	await page.evaluate(() => void ((window as unknown as { __full: boolean }).__full = true));
	await appendToEditor(page, '\n\nSaved all the same');
	await saved(page);
	await page.clock.fastForward(2500); // past the notice's own wait
	await expect(pill(page, FULL)).toHaveCount(0);
});

// The action toast's lifetime, on the page clock: still up just before its 6 s (`ACTION_DURATION`, lib/notify.ts), gone
// just after. toast-clearance.spec.ts pins its toasts to measure where they stand, so this is the test of how long one stays.
test('@smoke an action notice leaves on its own after its dwell', async ({ page }) => {
	await page.clock.install();
	await gotoStudio(page);
	await openInspector(page);
	await openSection(page, CHROME.deckTab.chrome);
	// From here only the test moves the page's time: an installed clock otherwise keeps pace with the wall clock, and an
	// expect's retries would wait the dwell out. Paused before the toast rises, so its whole dwell is on this clock.
	await pauseFrames(page);
	await page.getByRole('switch', { name: 'Pagination' }).click();
	const action = pill(page, 'Pagination off');
	// Raising the toast takes a timer, so the clock steps a frame at a time until it shows: its dwell began in the last step.
	await stepFramesUntil(page, () => action.isVisible(), 120);
	// The dwell starts on the first frame at full opacity (#4757). The fade is CSS, on real time, so it is waited out while
	// the page's clock stands still; then a few frames start the dwell.
	await expect(action).toHaveCSS('opacity', '1');
	await page.clock.runFor(100);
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
		window.dispatchEvent(new CustomEvent('feybon:notify-action', { cancelable: true, detail }));
	});
	const save = pill(page, 'deck.pdf is ready').getByRole('button', { name: 'Save', exact: true });
	await expect(save).toBeVisible();
	const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0);
	if (hasTouch) await save.tap();
	else await save.click();
	await expect.poll(() => page.evaluate(() => (window as unknown as { __pressed: number }).__pressed)).toBe(1);
	await expect(page.getByRole('dialog')).toBeVisible();
});

// #4757: on a slow first visit the page freezes for seconds, the toast's fade-in waits, and its time ran out unseen. The
// freeze here is forced: the main thread is held for 7 s, longer than the 6 s dwell, from the moment the toast is added.
// Only a lower bound is asserted, so a slow runner cannot fail it: a late timer keeps the toast up longer, never shorter.
test('@smoke @webkit-phone @crosswidth a notice raised into a frozen page still stands its full time once it can be seen', async ({ page }) => {
	await gotoStudio(page);
	const stood = await page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				const pill = () => [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')].find((t) => t.textContent?.includes('Frozen notice'));
				let seenAt = 0;
				let gone = false;
				const watch = new MutationObserver(() => {
					const el = pill();
					if (!el) return;
					watch.disconnect();
					const end = performance.now() + 7000;
					while (performance.now() < end);
					new MutationObserver(() => {
						if (gone || el.dataset.removed !== 'true') return;
						gone = true;
						resolve(seenAt ? performance.now() - seenAt : 0);
					}).observe(el, { attributes: true });
					const look = () => {
						if (gone || seenAt) return;
						if (Number(getComputedStyle(el).opacity) > 0.99) seenAt = performance.now();
						else requestAnimationFrame(look);
					};
					requestAnimationFrame(look);
				});
				watch.observe(document.body, { childList: true, subtree: true });
				window.dispatchEvent(new CustomEvent('feybon:notify-action', { cancelable: true, detail: { message: 'Frozen notice', opts: { label: 'Undo', onClick: () => {} } } }));
			}),
	);
	// 6 s is `ACTION_DURATION` (lib/notify.ts); 100 ms covers the two watchers seeing the same frame in either order.
	expect(stood, 'ms from the first frame that showed the notice to the start of its close').toBeGreaterThan(5900);
});

// #4757, the deck's half: the final delete follows the notice's time, so an Undo that shows late still works. The notice is
// held unseen by a style for 20 s of the page's clock, and the Studio's second boot pass, which ends the deletes an earlier
// page left behind, is held back (by its 7.5 s delay) and run inside that wait, where a slow boot puts it.
test('@smoke a deck delete whose notice shows late can still be undone', async ({ page }) => {
	await page.clock.install();
	await page.addInitScript(() => {
		const w = window as unknown as { __bootPass?: () => void };
		const real = window.setTimeout;
		window.setTimeout = ((fn: () => void, delay?: number, ...args: unknown[]) => {
			if (delay !== 7500) return real(fn, delay, ...args);
			w.__bootPass = fn;
			return 0;
		}) as typeof window.setTimeout;
	});
	await gotoStudio(page);
	const veil = await page.addStyleTag({ content: '[data-sonner-toast] { opacity: 0 !important; }' });
	await deckSwitcher(page).click();
	const row = page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' });
	await row.hover();
	await row.getByRole('button', { name: 'Delete Q3 Board Review' }).click();
	await expect(row).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await page.clock.runFor(20_000);
	const ran = await page.evaluate(() => {
		const pass = (window as unknown as { __bootPass?: () => void }).__bootPass;
		pass?.();
		return !!pass;
	});
	expect(ran, 'the held boot pass ran').toBe(true);
	await page.clock.runFor(100);
	await veil.evaluate((el) => (el as HTMLElement).remove());
	const undo = pill(page, 'Deleted “Q3 Board Review”.').getByRole('button', { name: 'Undo', exact: true });
	await undo.click();
	await expect(deckSwitcher(page)).toContainText('Q3 Board Review');
	// Undone for good: past the time the delete would have ended, the deck is still in the list.
	await page.clock.runFor(10_000);
	await expect.poll(() => page.evaluate(() => localStorage.getItem('feybon-studio-staged-deletes'))).toBeNull();
	await expect(deckSwitcher(page)).toContainText('Q3 Board Review');
});

/** Raise an action notice from outside the bundle. Its Undo raises `followUp`, as a Studio Undo that comes too late does. */
const raise = (page: import('@playwright/test').Page, message: string, followUp?: string) =>
	page.evaluate(
		([first, next]) => {
			const say = (m: string, onClick: () => void) => void window.dispatchEvent(new CustomEvent('feybon:notify-action', { cancelable: true, detail: { message: m, opts: { label: 'Undo', onClick } } }));
			say(first as string, () => next && say(next, () => {}));
		},
		[message, followUp],
	);

// Sonner holds a notice open under the pointer, but forgets the hover when the only notice up is raised again, which is how
// a notice gets its time (#4757). The pointer here is parked before the notice comes and never moves, so nothing reminds it.
test('@smoke a pointer already resting where a notice appears holds it open', async ({ page }) => {
	await page.clock.install();
	await gotoStudio(page);
	// The first notice only shows where they stand.
	await raise(page, 'Notice one');
	const one = pill(page, 'Notice one');
	await expect(one).toHaveCSS('opacity', '1');
	const box = await one.boundingBox();
	if (!box) throw new Error('the notice has no box');
	await page.clock.runFor(8_000);
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

	await page.mouse.move(box.x + 30, box.y + box.height / 2);
	await raise(page, 'Notice two');
	const two = pill(page, 'Notice two');
	await expect(two).toHaveCSS('opacity', '1');
	await page.clock.runFor(15_000);
	await expect(two, 'held open by the still pointer').toBeVisible();
	await page.mouse.move(5, 5);
	await expect.poll(() => two.evaluate((el) => el.matches(':hover'))).toBe(false);
	await page.clock.runFor(8_000);
	await expect(two, 'and it leaves once the pointer has').toHaveCount(0);
});

// WebKit keeps `:hover` on a notice after a tap, with no pointer there, and a mouse stays where it clicked. Neither may hold
// the notice that comes next: a person who pressed Undo has not pointed at it (#4757). A mouse in WebKit is left to
// notify.dom.test.tsx: there Sonner itself sometimes takes the still mouse for a new one, on any build (2 of 40 runs).
test('@smoke @webkit-phone @crosswidth the notice an Undo raises leaves on its own', async ({ page, hasTouch }) => {
	await page.clock.install();
	await gotoStudio(page);
	await raise(page, 'Notice one', 'Too late to undo');
	const undo = pill(page, 'Notice one').getByRole('button', { name: 'Undo', exact: true });
	await expect(pill(page, 'Notice one')).toHaveCSS('opacity', '1');
	await (hasTouch ? undo.tap() : undo.click());
	const next = pill(page, 'Too late to undo');
	await expect(next).toHaveCSS('opacity', '1');
	await page.clock.runFor(9_000);
	await expect(next, 'gone once its dwell ends, with nothing touched since').toHaveCount(0);
});
