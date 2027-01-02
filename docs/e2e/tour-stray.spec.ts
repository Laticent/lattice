import type { Page } from '@playwright/test';
import { expect, gotoStudio, livePreview, openShowMe, test } from './studio-fixture';

// A wrong press never ends a tour or a lesson, and never reaches the deck. The run stands still, shows Play, and
// goes on from the same place; on the user's turn it says where to press instead. It ends when it finishes, on
// Escape, on Stop, and on Back where the device has one. (Vetrina `takeover.onStray`, lib/vetrina/README.md §Stray
// input; the event-by-event rules are unit-tested in lib/vetrina/stray.test.ts.)

test.describe.configure({ timeout: 120_000 });

const STAGE = '.vetrina-stage';
const LINE = '.vetrina-narration';
const go = (page: Page) => page.getByRole('button', { name: 'Play', exact: true });
const stop = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true });

/** Start a lesson by its address, which works the same at every width. */
async function lesson(page: Page, id: string): Promise<void> {
	await gotoStudio(page, { query: `?lesson=${id}` });
	await expect(page.locator(STAGE)).toBeVisible({ timeout: 30_000 });
}
/** Start the narrated welcome tour, which every width has and which edits nothing. */
async function tour(page: Page): Promise<void> {
	await gotoStudio(page);
	await startTour(page);
}
async function startTour(page: Page): Promise<void> {
	await openShowMe(page);
	await page.locator('[data-tour="welcome"]').first().click();
	await expect(page.locator(STAGE)).toBeVisible({ timeout: 30_000 });
}
async function press(page: Page, x: number, y: number): Promise<void> {
	if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
	else await page.mouse.click(x, y);
}
/** A fingerprint of every stored deck's text, and the decks the user made. A saved deck starts in localStorage and the
 *  Studio moves it into its vault a few seconds after it opens, so both are read, and the move itself changes nothing. */
const decks = (page: Page) =>
	page.evaluate(async () => {
		const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, '0')).join('');
		const texts = Object.entries(localStorage).filter(([k]) => k.startsWith('feybon-studio-src-')).map(([, v]) => JSON.parse(v) as string);
		const marks = await Promise.all(texts.map(async (t) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))));
		if ((await indexedDB.databases()).some((d) => d.name === 'feybon-vault')) {
			const db = await new Promise<IDBDatabase>((ok, no) => {
				const q = indexedDB.open('feybon-vault');
				q.onsuccess = () => ok(q.result);
				q.onerror = () => no(q.error);
			});
			const files = db.objectStoreNames.contains('entries')
				? await new Promise<{ path: string; sha256: string }[]>((ok, no) => {
						const q = db.transaction('entries').objectStore('entries').getAll();
						q.onsuccess = () => ok(q.result);
						q.onerror = () => no(q.error);
					})
				: [];
			db.close();
			marks.push(...files.filter((f) => f.path.startsWith('Decks/') && f.sha256).map((f) => f.sha256));
		}
		const own = (JSON.parse(localStorage.getItem('feybon-studio-deck-index') ?? '[]') as { id: string; builtin?: boolean }[]).filter((d) => !d.builtin).map((d) => d.id);
		return JSON.stringify({ own, marks: [...new Set(marks)].sort() });
	});

test('a press while the tour talks pauses it; Play goes on; the press reaches nothing @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await tour(page);
	const size = page.viewportSize() ?? { width: 1440, height: 900 };
	const seen = await page.evaluateHandle(() => {
		const log: string[] = [];
		for (const t of ['pointerdown', 'mousedown', 'click', 'keydown']) document.body.addEventListener(t, (e) => !(e.target as Element).closest('.vetrina-stage') && log.push(t), true);
		return log;
	});
	await press(page, size.width / 2, size.height * 0.4);
	await expect(go(page)).toBeVisible();
	await expect(page.locator(LINE)).toHaveText('Paused');
	expect(await seen.evaluate((l) => l)).toEqual([]);
	await go(page).click();
	await expect(go(page)).toBeHidden();
	await expect(page.locator(LINE)).not.toHaveText('Paused');
	await expect(page.locator(STAGE)).toBeVisible();
	await stop(page).click();
	await expect(page.locator(STAGE)).toHaveCount(0);
});

test('a key pauses it and the keyboard lands on Play; Escape ends it from there @gecko', async ({ page }) => {
	await tour(page);
	await page.keyboard.press('j');
	await expect(go(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(go(page)).toBeHidden();
	await expect(page.locator(STAGE)).toBeVisible();
	// What a menu that is still closing does: it hands the focus to its button after Play took it.
	await page.keyboard.press('j');
	await expect(go(page)).toBeFocused();
	await page.evaluate(() => document.querySelector<HTMLElement>('header button:not([disabled])')?.focus());
	await expect(go(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(go(page)).toBeHidden();
	await page.keyboard.press('j');
	await expect(go(page)).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page.locator(STAGE)).toHaveCount(0);
});

test('a wrong press on your turn keeps the lesson, says where to press, and then the right one works @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await lesson(page, 'present');
	await expect(page.locator(LINE)).toContainText('Click Present');
	const size = page.viewportSize() ?? { width: 1440, height: 900 };
	await press(page, size.width / 2, size.height * 0.4);
	await expect(page.locator(LINE)).toHaveText(/^Not that one\. Press .*where I'm pointing\.$/);
	await expect(go(page)).toBeHidden();
	const target = page.locator('button[data-demo="present"]:visible').first();
	const box = await target.boundingBox();
	if (!box) throw new Error('Present is not on screen');
	await press(page, box.x + box.width / 2, box.y + box.height / 2);
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible();
	await expect(page.locator(LINE)).toContainText('arrow keys');
});

test('Stop and Play work over a sheet the lesson opened, which stays as it was @crosswidth @webkit-phone @gecko', async ({ page }) => {
	await lesson(page, 'export-pdf');
	await expect(page.locator('[data-demo="share-pdf"]')).toBeVisible({ timeout: 30_000 }); // it opened Share itself
	// Between turns a press pauses; during one it gets the hint. Either way the sheet must not notice.
	await expect(async () => {
		if (!(await go(page).isVisible())) await page.keyboard.press('j');
		await expect(go(page)).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 60_000 });
	await go(page).click();
	await expect(go(page)).toBeHidden();
	await expect(page.locator(STAGE)).toBeVisible();
	await expect(page.locator('[data-demo="share-pdf"], [data-demo="pdf-download"]').first()).toBeVisible();
	await expect(stop(page)).toBeVisible(); // by role: a dialog hiding the page from screen readers has not hidden it
	await stop(page).click();
	await expect(page.locator(STAGE)).toHaveCount(0);
	await expect(page.locator('[data-demo="share-pdf"], [data-demo="pdf-download"]').first()).toBeVisible();
});

test('Back ends the tour and nothing else, and leaves no history behind @mobile @webkit-phone', async ({ page }) => {
	await tour(page);
	const state = () => page.evaluate(() => document.documentElement.dataset.overlayBack);
	await expect.poll(state).toMatch(/^\d+\/1\/0$/);
	const url = page.url();
	await page.goBack();
	await expect(page.locator(STAGE)).toHaveCount(0);
	expect(page.url()).toBe(url);
	await expect.poll(state).toBe('0/0/0');
	// Ended the other way, the entry it added is taken back too.
	await startTour(page);
	await expect.poll(state).toMatch(/^\d+\/1\/0$/);
	await stop(page).click();
	await expect.poll(state).toBe('0/0/0');
});

// Not in Firefox here: a test machine without a sound device never starts its sound, and then the tour rightly waits for Play.
test('a hidden tab pauses it, and it goes on by itself when the tab is back @webkit-phone', async ({ page }) => {
	await tour(page);
	await expect(page.locator(LINE)).not.toHaveText('Press anywhere to pause');
	const line = (await page.locator(LINE).textContent()) ?? '';
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
	});
	await expect(page.locator(LINE)).toHaveText('Paused');
	await page.evaluate(() => {
		delete (document as { visibilityState?: string }).visibilityState;
		document.dispatchEvent(new Event('visibilitychange'));
	});
	await expect(page.locator(LINE)).toHaveText(line);
	await expect(go(page)).toBeHidden();
	await expect(page.locator(STAGE)).toBeVisible();
});

test('a window made narrow holds the tour, says why, and it goes on at the old size', async ({ page }) => {
	await tour(page);
	const size = page.viewportSize() ?? { width: 1440, height: 900 };
	await page.setViewportSize({ width: 390, height: 800 });
	await expect(page.locator(LINE)).toHaveText('Turn or resize the screen back to go on.');
	await expect(go(page)).toBeHidden();
	await expect(stop(page)).toBeVisible();
	await page.setViewportSize(size);
	await expect(page.locator(LINE)).not.toHaveText('Turn or resize the screen back to go on.');
	await expect(page.locator(STAGE)).toBeVisible();
});

test('a phone turned sideways holds the tour, a tap there changes nothing, and it goes on upright @webkit-phone', async ({ page }) => {
	await tour(page);
	const up = page.viewportSize() ?? { width: 393, height: 659 };
	await page.setViewportSize({ width: 734, height: 343 });
	await expect(page.locator(LINE)).toHaveText('Turn or resize the screen back to go on.');
	await press(page, 300, 120);
	await expect(go(page)).toBeHidden();
	await expect(stop(page)).toBeVisible();
	await page.setViewportSize(up);
	await expect(page.locator(LINE)).not.toHaveText('Turn or resize the screen back to go on.');
	await expect(page.locator(STAGE)).toBeVisible();
});

test('the page still scrolls under a tour, and scrolling does not pause it', async ({ page }) => {
	await tour(page);
	const box = await page.locator('#studio-pane-preview').boundingBox();
	if (!box) throw new Error('no preview');
	// A box of its own that scrolls, standing in the page the tour runs over: the Studio at this size has nothing to scroll.
	const scroller = await page.evaluateHandle(({ x, y }) => {
		const el = document.createElement('div');
		el.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:200px;height:200px;overflow:auto;z-index:50;background:#fff`;
		el.innerHTML = '<div style="height:2000px"></div>';
		return document.body.appendChild(el);
	}, box);
	await page.mouse.move(box.x + 100, box.y + 100);
	await page.mouse.wheel(0, 200);
	await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(200);
	await expect(go(page)).toBeHidden();
});

test('a turn is taken by keyboard: Tab and Shift lead there, Enter does it, and nothing more gets in @gecko', async ({ page }) => {
	await savedDeck(page);
	await lesson(page, 'present');
	await expect(page.locator(LINE)).toContainText('Click Present');
	const target = page.locator('button[data-demo="present"]:visible').first();
	for (let i = 0; i < 80 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
	await expect(target).toBeFocused();
	for (const k of ['Shift', 'ArrowDown']) await page.keyboard.press(k);
	await expect(page.locator(LINE)).toContainText('Click Present');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible();
	await expect(page.locator(LINE)).toContainText('arrow keys');
});

test('after a turn done by keyboard, dictation and a drop still do not reach the deck', async ({ page }) => {
	const before = await savedDeck(page);
	await lesson(page, 'coach');
	await expect(page.locator(LINE)).toContainText('Click Coach', { timeout: 60_000 });
	await page.locator('[aria-label="Toggle Coach"]:visible').first().focus();
	await page.keyboard.press('Enter');
	await expect(page.locator(LINE)).not.toContainText('Click Coach');
	// Real input from the browser itself: a page's own synthetic drop is not the user's, and the guard lets it by.
	const field = page.locator('#studio-pane-editor').locator('.cm-content, .ProseMirror').filter({ visible: true }).first();
	const box = await field.boundingBox();
	if (!box) throw new Error('no editor');
	const cdp = await page.context().newCDPSession(page);
	const data = { items: [{ mimeType: 'text/plain', data: 'DROPPED' }], dragOperationsMask: 1 };
	for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x: box.x + 60, y: box.y + 30, data });
	await field.evaluate((el) => (el as HTMLElement).focus());
	await cdp.send('Input.insertText', { text: 'DICTATED' });
	await expect(page.locator(STAGE)).toBeVisible();
	await expect(field).not.toContainText(/DROPPED|DICTATED/);
	await stop(page).click();
	await gotoStudio(page);
	expect(await decks(page)).toBe(before);
});

test('what the user types on their turn, and after it, reaches the deck', async ({ page }) => {
	const before = await savedDeck(page);
	await lesson(page, 'write-slide');
	await expect(page.locator(LINE)).toContainText('Your turn', { timeout: 60_000 });
	const field = page.locator('#studio-pane-editor .cm-content, #studio-pane-editor .ProseMirror').filter({ visible: true }).first();
	await field.click();
	await page.keyboard.type('Zebra crossing ahead', { delay: 60 });
	await expect(page.locator(LINE)).toContainText('Keep typing');
	await page.keyboard.type(' and more', { delay: 60 });
	await expect(field).toContainText('Zebra crossing ahead and more');
	await expect.poll(() => decks(page)).not.toBe(before);
	await gotoStudio(page);
	await expect(livePreview(page).locator('body')).toContainText('Zebra crossing ahead and more');
});

// THE HARD LINE. Nobody's deck is changed or lost by a press during a tour. A seeded person who presses everywhere,
// types, pastes, deletes, undoes and saves, all through a run that itself edits nothing.
const KEYS = ['a', 'Enter', 'Backspace', 'Delete', ' ', '/', 'ControlOrMeta+a', 'ControlOrMeta+x', 'ControlOrMeta+v', 'ControlOrMeta+z', 'ControlOrMeta+Shift+z', 'ControlOrMeta+b', 'ControlOrMeta+k', 'ControlOrMeta+Enter', 'ControlOrMeta+d', 'ArrowDown', 'Tab', 'Shift+Tab', 'F2', 'Alt+ArrowUp'];
function random(seed: number): () => number {
	let s = seed;
	return () => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}
/** The Studio open on a deck the user already saved. Returns everything stored about decks. */
async function savedDeck(page: Page): Promise<string> {
	await gotoStudio(page);
	await page.evaluate(() => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify('---\npalette: cuoio\n---\n\n# Kept words\n\nNobody may change this.\n\n---\n\n## Second slide\n\n- one\n- two\n')));
	await gotoStudio(page);
	await expect(livePreview(page).locator('section').first()).toContainText('Kept words');
	// Something to paste, copied the way a person does, or every paste below would be an empty one.
	await page.evaluate(() => {
		const i = Object.assign(document.createElement('input'), { value: 'PASTED', id: 'to-copy' });
		i.style.cssText = 'position:fixed;top:0;left:0;z-index:9999999';
		document.body.append(i);
		i.select();
	});
	await page.keyboard.press('ControlOrMeta+c');
	await page.evaluate(() => document.getElementById('to-copy')?.remove());
	const stored = await decks(page);
	expect(JSON.parse(stored).marks).toHaveLength(1);
	return stored;
}
/** One seeded person pressing anything, anywhere, until `times` runs out or `over` says to stop. Returns how much they did. */
async function flail(page: Page, times: number, over: () => Promise<boolean>): Promise<number> {
	const rand = random(20270101);
	const size = page.viewportSize() ?? { width: 1440, height: 900 };
	let done = 0;
	for (let i = 0; i < times && !(await over()); i++) {
		if (await go(page).isVisible()) await go(page).click();
		// Most presses go for the deck's own text, wherever it is on screen: that is where a stray one would hurt.
		const text = await page.evaluate(() => {
			const r = [...document.querySelectorAll('[contenteditable="true"]')].map((el) => el.getBoundingClientRect()).find((b) => b.width > 40 && b.height > 20 && b.bottom > 20 && b.top < window.innerHeight - 20);
			return r ? { x: r.left, y: Math.max(0, r.top), width: r.width, height: Math.min(window.innerHeight, r.bottom) - Math.max(0, r.top) } : null;
		});
		const area = text && rand() < 0.7 ? text : { x: 0, y: 0, width: size.width, height: size.height };
		const x = area.x + 4 + rand() * (area.width - 8);
		const y = area.y + 4 + rand() * (area.height - 8);
		// The tour's own buttons are the one place a press should do something.
		if (await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('.vetrina-stage'), [x, y])) continue;
		if (rand() < 0.5) await press(page, x, y);
		else {
			const key = KEYS[Math.floor(rand() * KEYS.length)];
			// Tab can reach those buttons too, and Space or Enter on Stop is a way to end the tour, not a stray key.
			if (/Enter$|^ $/.test(key) && (await page.evaluate(() => !!document.activeElement?.closest('.vetrina-stage')))) continue;
			await page.keyboard.press(key);
		}
		done++;
	}
	return done;
}
for (const [name, start] of [
	['a tour', tour],
	['a lesson', (page: Page) => lesson(page, 'export-pdf')],
] as const) {
	test(`no press, key or paste during ${name} changes a deck @crosswidth @webkit-phone @webkit-tablet @gecko`, async ({ page }) => {
		const before = await savedDeck(page);
		const words = (await livePreview(page).locator('section').first().textContent()) ?? '';
		await start(page);
		// It may finish on its own; that is allowed, being ended is not.
		const done = await flail(page, 60, async () => (await page.locator(STAGE).count()) === 0);
		expect(done).toBeGreaterThan(30);
		if ((await page.locator(STAGE).count()) > 0) await stop(page).click();
		await expect(page.locator(STAGE)).toHaveCount(0);
		// The stored deck trails the editor by the autosave. A reload flushes and reads back what was kept.
		await gotoStudio(page);
		await expect.poll(() => decks(page)).toBe(before);
		expect((await livePreview(page).locator('section').first().textContent()) ?? '').toBe(words);
	});
}

test('the same person does change a deck when nothing holds the input back, so the test above can fail', async ({ page }) => {
	// The guard listens on `window`, in the capture phase. Without those listeners the tour runs and holds nothing.
	await page.addInitScript(() => {
		const add = window.addEventListener.bind(window);
		window.addEventListener = (type: string, fn: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
			const capture = o === true || (typeof o === 'object' && o?.capture);
			if (capture && document.documentElement.dataset.noGuard) return;
			add(type, fn, o);
		};
	});
	const before = await savedDeck(page);
	await openShowMe(page);
	await page.evaluate(() => {
		document.documentElement.dataset.noGuard = '1';
	});
	await page.locator('[data-tour="welcome"]').first().click();
	await expect(page.locator(STAGE)).toBeVisible({ timeout: 30_000 });
	await page.evaluate(() => document.documentElement.removeAttribute('data-vetrina-holding'));
	const changed = async () => (await decks(page)) !== before;
	await flail(page, 90, changed);
	await expect.poll(changed).toBe(true);
});
