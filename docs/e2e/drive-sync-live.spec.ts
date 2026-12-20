import { expect, type Page } from '@playwright/test';
import { fakeDrive } from '../src/lib/vault/fake-drive.test-helper';
import { CADENCE, chip, closeLibrary, connect, deckText, ID, openLibrary, resume, secondDevice, seedDeck, stubGoogle, test, type } from './drive-fixture';
import { deckSwitcher, expectNotice, gotoStudio, livePreview, waitForStudioPaint } from './studio-fixture';

// S6C, THE SYNC RECOVERY POINT, ON THE REAL STUDIO (lib/drive-sync/README.md; the owner's words on #3581, comments
// 7686051132 and 7686093471: "no one should refresh to see the change between studio instances"). Two persistent contexts
// are two devices on one Google account over the fake Drive (drive-fixture.ts). Device A only makes changes, at desktop
// size; device B is the Studio under test, at the project's width and engine, and it never reloads once it is synced.
//
// The cadence itself (an edit in Drive within 5 s of its save, another device sees it within 15 s) is proved on a
// controlled clock in engine.test.ts. Here the clock is real, so each wait is a signal with room for a loaded runner,
// and the times measured are attached to the test (#32). A real Drive is UNVERIFIED (HARD RULE #23).

test.use({ helperDesktop: true });
test.describe.configure({ timeout: 480_000 });

/** A change on A shows on B: about 5 s to Drive and up to 10 s to B's next poll, with room for a loaded runner. */
const LIVE = { timeout: 60_000 };
const md = (drive: ReturnType<typeof fakeDrive>, id = ID) => drive.files().find((f) => f.path === `Lattice/Decks/${id}.md` && !f.trashed);
const mdText = (drive: ReturnType<typeof fakeDrive>, id = ID) => new TextDecoder().decode(md(drive, id)?.bytes ?? new Uint8Array());

/** Whether B's deck switcher lists a deck titled `title`: opens the list, reads it, closes it. */
async function listed(page: Page, title: string): Promise<boolean> {
	await deckSwitcher(page).click();
	await expect(page.getByRole('menuitem', { name: 'New deck' })).toBeVisible();
	const n = await page.getByRole('menuitem').filter({ hasText: title }).count();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	return n > 0;
}

/** Delete a deck from A's switcher. Its row's trash button shows only on hover, which WebKit's pointer does not always
 *  give a nested button, so the click is sent to the button itself: A is only the device that makes the change. */
async function deleteOnA(page: Page, title: string): Promise<void> {
	await deckSwitcher(page).click();
	await expect(page.getByRole('menuitem').filter({ hasText: title }).first()).toBeVisible();
	await page.locator(`button[aria-label="Delete ${title}"]`).dispatchEvent('click');
	await expect(page.getByRole('menuitem').filter({ hasText: title })).toHaveCount(0);
	if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
}

/** The Library, open: wide, it stays docked after `closeLibrary`, and its button would close it. */
async function showLibrary(page: Page): Promise<void> {
	if (!(await page.getByTestId('library-import-input').count())) await openLibrary(page);
	await expect(page.getByTestId('library-import-input')).toBeAttached();
}

/** Two devices, the deck synced to both and open on B, B's sync resumed after the reload that opened it. */
async function pair(devices: { a: import('@playwright/test').BrowserContext; b: import('@playwright/test').BrowserContext }) {
	const drive = fakeDrive();
	await stubGoogle(devices.a, drive, undefined, 'a');
	await stubGoogle(devices.b, drive, undefined, 'b');
	const a = await devices.a.newPage();
	await seedDeck(a);
	await connect(a);
	await closeLibrary(a);
	await expect.poll(() => mdText(drive), CADENCE).toContain('- first line');
	const b = await secondDevice(devices);
	await b.evaluate((id) => {
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: id, slideIndex: 0 }));
		sessionStorage.removeItem('lattice-studio-tab-deck'); // a seed is a new tab's state: no deck of its own (open-deck-per-tab)
		history.replaceState(history.state, '', location.pathname + location.hash); // nor an address naming one (?deck=, 2026-12-20-studio-deck-in-the-url.md)
	}, ID);
	await b.reload();
	await waitForStudioPaint(b);
	await expect.poll(() => deckText(b), { timeout: 30_000 }).toContain('- first line');
	await resume(b);
	return { drive, a, b };
}

test.describe('Two open Studios stay in step, with no reload (S6c) @crosswidth @webkit-phone @gecko', () => {
	test('an edit, a new deck, a deleted deck and a photo made on one device show on the other with no reload', async ({ devices }) => {
		const { drive, a, b } = await pair(devices);
		// From here B never loads a page again: every change below must reach its open Studio as it is. (A history entry an
		// overlay pushes is not a load; `load` fires only for a whole document.)
		let loads = 0;
		b.on('load', () => loads++);
		const took: Record<string, number> = {};
		const timed = async (name: string, fn: () => Promise<void>) => {
			const t0 = Date.now();
			await fn();
			took[name] = Date.now() - t0;
		};

		// 1. An edit on A: B's editor and B's preview show it.
		await type(a, '\n- live from A');
		await timed('edit in the editor', () => expect.poll(() => deckText(b), LIVE).toContain('live from A'));
		await expect(livePreview(b).locator('body')).toContainText('live from A', LIVE);

		// 2. A new deck on A: B's deck list shows it.
		await deckSwitcher(a).click();
		await a.getByRole('menuitem', { name: 'New deck' }).click();
		await type(a, '# Second deck\n\n- made on A');
		await timed('new deck in the list', () => expect.poll(() => listed(b, 'Second deck'), LIVE).toBe(true));

		// 3. That deck deleted on A: it leaves B's list.
		await deleteOnA(a, 'Second deck');
		await timed('deleted deck off the list', () => expect.poll(() => listed(b, 'Second deck'), LIVE).toBe(false));

		// 4. A photo added on A: it shows in B's open Library.
		await showLibrary(b);
		await showLibrary(a);
		await a.evaluate(async () => {
			const c = document.createElement('canvas');
			c.width = 600;
			c.height = 400;
			const g = c.getContext('2d') as CanvasRenderingContext2D;
			g.fillStyle = '#2840d0';
			g.fillRect(0, 0, 600, 400);
			const blob: Blob = await new Promise((r) => c.toBlob((x) => r(x as Blob), 'image/png'));
			const dt = new DataTransfer();
			dt.items.add(new File([blob], 'live-plan.png', { type: 'image/png' }));
			const input = document.querySelector('[data-testid="library-import-input"]') as HTMLInputElement;
			input.files = dt.files;
			input.dispatchEvent(new Event('change', { bubbles: true }));
		});
		await a.getByRole('dialog').getByRole('button', { name: /^Add photo/ }).click();
		await expect(a.locator('[data-media-card="live-plan"]')).toBeVisible();
		await closeLibrary(a);
		await timed('photo in the Library', () => expect(b.locator('[data-media-card="live-plan"]')).toBeVisible(LIVE));
		await closeLibrary(b);

		// 5. The deck open on B deleted on A: B says so and opens another deck.
		await deleteOnA(a, 'Synced deck');
		await timed('open deck deleted', async () => {
			await expectNotice(b, /Another device deleted this deck/, LIVE);
		});
		expect(await listed(b, 'Synced deck')).toBe(false);
		expect(await deckText(b)).not.toContain('live from A');

		expect(loads, 'B never reloaded').toBe(0);
		await test.info().attach('times on B (ms, real clock)', { body: JSON.stringify(took, null, 2), contentType: 'application/json' });
		console.log(`[${test.info().project.name}] times on B (ms): ${JSON.stringify(took)}`);
		expect(drive.transportErrors).toEqual([]);
	});

	test('a hidden tab that syncs keeps polling while another tab of the browser is visible and used', async ({ devices }) => {
		const { a, b } = await pair(devices);
		// B's first tab syncs (it holds the lock). A second tab opens on the same deck; it never syncs itself.
		const b2 = await devices.b.newPage();
		await gotoStudio(b2);
		await expect.poll(() => deckText(b2), { timeout: 30_000 }).toContain('- first line');
		// The person hides the tab that syncs and works in the second one (drive-presence.ts tells the first).
		await b.evaluate(() => {
			Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
		});
		await b2.keyboard.press('Shift');
		await type(a, '\n- seen in the second tab');
		await expect.poll(() => deckText(b2), LIVE).toContain('seen in the second tab');
	});

	// #4314, the owner's "A′+4" (command center event 260d038e-c9df-4e9d-9609-81b2288d53e9, 2026-12-18), which changes
	// #4203's "sent on leave": a hidden or closing page starts no vault write, so nothing is sent on hide. Shown again, the
	// tab sends at once; closed, it leaves the edit in this browser and the next start sends it.
	test('a hidden tab sends its edit once it is shown again; a closing tab sends nothing, and the next start sends it', async ({ devices }) => {
		const drive = fakeDrive();
		const google = await stubGoogle(devices.a, drive, undefined, 'a');
		const a = await devices.a.newPage();
		await seedDeck(a);
		await connect(a);
		await closeLibrary(a);
		await expect.poll(() => mdText(drive), CADENCE).toContain('- first line');
		const saved = (text: string) => expect.poll(() => a.evaluate((t) => (localStorage.getItem('lattice-studio-boot-src') ?? '').includes(t), text)).toBe(true);
		const setHidden = (hidden: boolean) =>
			a.evaluate((h) => {
				Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true });
				Object.defineProperty(document, 'hidden', { value: h, configurable: true });
				document.dispatchEvent(new Event('visibilitychange'));
			}, hidden);

		// Hidden, the edit waits; shown again, it goes up at once, with no promotion wait. Both halves are proved on a
		// controlled clock (engine.test.ts, "a hidden tab holds its edits and starts nothing"); here the time from the
		// return to Drive is measured and attached.
		await type(a, '\n- before hide');
		await saved('before hide');
		await setHidden(true);
		const t0 = Date.now();
		await setHidden(false);
		await expect.poll(() => mdText(drive), { timeout: 30_000 }).toContain('before hide');
		const hideMs = Date.now() - t0;

		// Closing: what reaches Drive before the page is gone is measured, not promised (the token worker closes with the
		// page). The edit is in this browser either way, and the next start sends it. Two ways to close: Playwright's close
		// alone, and hidden then closed at once, which is what a person closing a tab fires.
		const closes: Record<string, number> = {};
		let page = a;
		for (const how of ['close', 'hide then close'] as const) {
			const tok = `at ${how}`;
			await type(page, `\n- ${tok}`);
			await expect.poll(() => page.evaluate((t) => (localStorage.getItem('lattice-studio-boot-src') ?? '').includes(t), tok)).toBe(true);
			const c0 = Date.now();
			if (how === 'hide then close') {
				await page.evaluate(() => {
					Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
					document.dispatchEvent(new Event('visibilitychange'));
				});
			}
			await page.close();
			// A measurement window, not a wait for correctness: a closed page sends no signal.
			let at = -1;
			for (let waited = 0; waited < 5_000 && at < 0; waited += 100) {
				if (mdText(drive).includes(tok)) at = Date.now() - c0;
				else await new Promise((r) => setTimeout(r, 100)); // flaky-ok: a closed page sends no signal; a 5 s measurement window that no assertion depends on
			}
			closes[how] = at;
			// The next start: sync resumes on a tap (the quiet pause), and the edit goes up.
			page = await devices.a.newPage();
			await gotoStudio(page);
			if (process.env.SYNC_SHOTS && how === 'close') {
				// Paused, the chip names the recovery point and says later edits wait here (the card's screenshots only).
				await showLibrary(page);
				google.refuse = true;
				await chip(page).click();
				await expect(page.locator('[data-drive-saved]')).toHaveText(/edits after that stay in this browser until sync resumes$/);
				const menu = page.getByRole('menu');
				await expect.poll(() => menu.evaluate((el) => el.getAnimations({ subtree: true }).filter((x) => x.playState === 'running').length)).toBe(0);
				await page.screenshot({ path: `${process.env.SYNC_SHOTS}/paused-${test.info().project.name}-${process.env.SYNC_VIEWPORT ?? 'default'}-${process.env.SYNC_SCHEME ?? 'light'}.png` });
				await page.keyboard.press('Escape');
				google.refuse = false;
				await closeLibrary(page);
			}
			await resume(page);
			await expect.poll(() => mdText(drive), CADENCE).toContain(tok);
		}
		const project = test.info().project.name;
		const words = (ms: number) => (ms < 0 ? 'not in Drive within 5 s; sent on the next start' : `in Drive after ${ms} ms`);
		await test.info().attach('leaving a tab (ms, real clock; -1: not within 5 s)', { body: JSON.stringify({ project, shownAgainMs: hideMs, ...closes }), contentType: 'application/json' });
		console.log(`[${project}] hidden then shown: in Drive ${hideMs} ms after the return; closed: ${words(closes.close)}; hidden then closed: ${words(closes['hide then close'])}`);

		// The chip names the recovery point once Drive holds every edit.
		await showLibrary(page);
		await chip(page).click();
		await expect(page.locator('[data-drive-saved]')).toHaveText(/^Saved to Drive at /);
		await page.keyboard.press('Escape');
		expect(drive.transportErrors).toEqual([]);
	});
});
